import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import NewAccountPage from '../page';
import * as api from '@herobm/sdk';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      'buttons.createCustomer': 'Create Customer',
      'columns.customerNumber': 'Customer Number',
      'columns.name': 'Name',
      'columns.country': 'Country',
      'columns.currency': 'Currency',
      cancel: 'Cancel',
      saving: 'Saving...',
      generalInfo: 'General Info',
      notConfigured: 'Not Configured',
    };
    return map[key] || key;
  },
}));

jest.mock('react-hot-toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/components/SettingsProvider', () => ({
  useSettings: () => ({
    baseCurrency: 'EUR',
    organization: { country: 'DE' },
    app: {},
  }),
}));

jest.mock('@/hooks/useDocumentTitle', () => ({
  useDocumentTitle: jest.fn(),
}));

jest.mock('@herobm/sdk', () => ({
  taxPositionsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  customerGroupsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  tradingTermsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  organizationsControllerFindAll: jest.fn().mockResolvedValue({ data: { data: [] } }),
  customersControllerCreate: jest.fn(),
}));

describe('NewAccountPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders Cancel and Create Customer action buttons in the EntityHeader', async () => {
    await act(async () => {
      render(<NewAccountPage />);
    });

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Customer' })).toBeInTheDocument();
  });

  it('navigates to /customers when Cancel is clicked', async () => {
    await act(async () => {
      render(<NewAccountPage />);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockPush).toHaveBeenCalledWith('/customers');
  });

  it('disables Create Customer button when required fields are missing and enables when filled', async () => {
    await act(async () => {
      render(<NewAccountPage />);
    });

    const createButton = screen.getByRole('button', { name: 'Create Customer' });
    expect(createButton).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('e.g. ACME-001'), {
      target: { value: 'ACME-001' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Acme Corporation'), {
      target: { value: 'Acme Corporation' },
    });

    expect(createButton).toBeEnabled();
  });

  it('submits a clean CreateCustomerDto payload without customerDiscount or actorId and redirects', async () => {
    (api.customersControllerCreate as jest.Mock).mockResolvedValue({
      data: { customerId: 'cust-123' },
    });

    await act(async () => {
      render(<NewAccountPage />);
    });

    fireEvent.change(screen.getByPlaceholderText('e.g. ACME-001'), {
      target: { value: 'ACME-001' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Acme Corporation'), {
      target: { value: 'Acme Corporation' },
    });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'US' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create Customer' }));

    await waitFor(() => {
      expect(api.customersControllerCreate).toHaveBeenCalledTimes(1);
    });

    const payload = (api.customersControllerCreate as jest.Mock).mock.calls[0][0];
    expect(payload).not.toHaveProperty('customerDiscount');
    expect(payload).not.toHaveProperty('actorId');
    expect(payload).toEqual({
      customerNumber: 'ACME-001',
      name: 'Acme Corporation',
      billingAddressCountry: 'US',
      currencyCode: 'USD',
      isTaxRegistered: false,
    });
    expect(mockPush).toHaveBeenCalledWith('/customers/cust-123');
  });
});
