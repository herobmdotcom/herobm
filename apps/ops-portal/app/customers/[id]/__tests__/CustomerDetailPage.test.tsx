import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import AccountDetailPage from '../page';
import * as api from '@herobm/sdk';

jest.mock('react', () => {
  const original = jest.requireActual('react');
  return {
    ...original,
    use: (promiseOrContext: any) => {
      if (promiseOrContext && typeof promiseOrContext.then === 'function') {
        return { id: 'cust-1' };
      }
      return original.use ? original.use(promiseOrContext) : promiseOrContext;
    },
  };
});

jest.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string) => key;
    t.has = () => true;
    return t;
  },
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => ({ get: jest.fn().mockReturnValue(null) }),
}));

jest.mock('@/components/SettingsProvider', () => ({
  useSettings: () => ({
    baseCurrency: 'AUD',
    app: {},
  }),
}));

jest.mock('@/components/shared/AuthGate', () => ({
  useAuth: () => ({
    permissions: [
      { resource: 'customers', action: 'read', effect: 'allow' },
      { resource: 'customers', action: 'write', effect: 'allow' },
      { resource: 'credit-control', action: 'write', effect: 'allow' },
    ],
  }),
}));

jest.mock('@/hooks/useDocumentTitle', () => ({
  useDocumentTitle: jest.fn(),
}));

jest.mock('@/components/shared/DetailTabGrid', () => ({
  __esModule: true,
  default: ({
    title,
    endpoint,
    columns,
    headerActions,
    rowHref,
  }: {
    title: React.ReactNode;
    endpoint: string;
    columns?: Array<{ field?: string; colId?: string; hide?: boolean }>;
    headerActions?: React.ReactNode;
    rowHref?: (row: Record<string, string>) => string;
  }) => (
    <div
      data-testid="detail-tab-grid"
      data-endpoint={endpoint}
      data-visible-columns={(columns || [])
        .filter((col) => !col.hide)
        .map((col) => col.field || col.colId || '')
        .join(',')}
      data-sample-row-href={
        rowHref
          ? rowHref({ invoiceId: 'inv-1', salesOrderId: 'so-1', creditNoteId: 'cn-1' })
          : ''
      }
    >
      <h2>{title}</h2>
      {headerActions}
    </div>
  ),
}));

jest.mock('../useCustomer', () => ({
  useAccount: () => ({
    customer: {
      customerId: 'cust-1',
      customerNumber: 'CUST-001',
      name: 'Acme Test Customer',
      stateCode: 'active',
      emailAddress1: 'billing@acme.com',
      contacts: [],
      childAccounts: [],
    },
    dto: {
      customerNumber: 'CUST-001',
      name: 'Acme Test Customer',
    },
    loading: false,
    saving: false,
    isDirty: false,
    isEditable: true,
    taxPositions: [],
    tradingTerms: [],
    accountGroups: [],
    hasDiscountRules: false,
    creditAssessment: null,
    loadAccount: jest.fn(),
    updateField: jest.fn(),
    saveField: jest.fn(),
    handleSave: jest.fn(),
    archiveAccount: jest.fn(),
    unarchiveAccount: jest.fn(),
  }),
}));

jest.mock('@herobm/sdk', () => ({
  __esModule: true,
  setSdkConfig: jest.fn(),
  pdfTemplatesControllerRunHook: jest.fn(),
  pdfTemplatesControllerGetAssignments: jest.fn().mockResolvedValue({ data: [] }),
  customerGroupsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  productGroupsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  supplierGroupsControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  customersControllerFindOne: jest.fn().mockResolvedValue({
    data: {
      customerId: 'cust-1',
      customerNumber: 'CUST-001',
      name: 'Acme Test Customer',
      emailAddress1: 'billing@acme.com',
      contacts: [],
    },
  }),
  customersControllerEmailDocument: jest.fn().mockResolvedValue({ data: { success: true } }),
  organizationsControllerGetSettings: jest.fn().mockResolvedValue({ data: {} }),
}));

describe('AccountDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders Print Statement, Email Statement, Print Overdue Notice, and Email Overdue Notice buttons in Credit section', async () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    await waitFor(() => {
      expect(screen.getByText('Print Statement')).toBeInTheDocument();
      expect(screen.getByText('Email Statement')).toBeInTheDocument();
      expect(screen.getByText('Print Overdue Notice')).toBeInTheDocument();
      expect(screen.getByText('Email Overdue Notice')).toBeInTheDocument();
    });
  });

  it('opens email statement dialog when Email Statement button is clicked', async () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    await waitFor(() => {
      expect(screen.getByText('Email Statement')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Email Statement'));

    await waitFor(() => {
      expect(screen.getByText('Email Customer Statement')).toBeInTheDocument();
    });
  });

  it('opens email overdue notice dialog when Email Overdue Notice button is clicked', async () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Email Overdue Notice' }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Email Overdue Notice' }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Email Overdue Notice' }),
      ).toBeInTheDocument();
    });
  });

  it('toggles Orders tab between By Order and By Part views', async () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'customers.orders' })[0]);

    await waitFor(() => {
      expect(screen.getByTestId('detail-tab-grid')).toHaveAttribute(
        'data-endpoint',
        '/api/sales-orders?customerId=cust-1&limit=50',
      );
    });

    fireEvent.click(screen.getByRole('tab', { name: 'customers.historyViews.byPart' }));

    await waitFor(() => {
      expect(screen.getByTestId('detail-tab-grid')).toHaveAttribute(
        'data-endpoint',
        '/api/sales-orders/lines?customerId=cust-1&limit=50',
      );
    });

    fireEvent.click(screen.getByRole('tab', { name: 'customers.historyViews.byOrder' }));

    await waitFor(() => {
      expect(screen.getByTestId('detail-tab-grid')).toHaveAttribute(
        'data-endpoint',
        '/api/sales-orders?customerId=cust-1&limit=50',
      );
    });
  });

  it('toggles Invoices tab between By Invoice and By Part views and links invoice rows to the invoice detail page', async () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'customers.invoices' })[0]);

    await waitFor(() => {
      const grid = screen.getByTestId('detail-tab-grid');
      expect(grid).toHaveAttribute(
        'data-endpoint',
        '/api/sales-invoices?customerId=cust-1&days=0&limit=50',
      );
      expect(grid).toHaveAttribute(
        'data-visible-columns',
        'invoiceNumber,orderNumber,stateCode,customerOrderNumber,totalAmount,createdOn',
      );
      expect(grid).toHaveAttribute('data-sample-row-href', '/sales-invoices/inv-1');
    });

    fireEvent.click(screen.getByRole('tab', { name: 'customers.historyViews.byPart' }));

    await waitFor(() => {
      const grid = screen.getByTestId('detail-tab-grid');
      expect(grid).toHaveAttribute(
        'data-endpoint',
        '/api/sales-invoices/lines?customerId=cust-1&days=0&limit=50',
      );
      expect(grid).toHaveAttribute('data-sample-row-href', '/sales-invoices/inv-1');
    });
  });

  it('places Projects as the last tab', () => {
    render(<AccountDetailPage params={Promise.resolve({ id: 'cust-1' })} />);

    const expectedOrder = [
      'customers.overview',
      'Contacts',
      'Delivery',
      'customers.orders',
      'customers.invoices',
      'Credit Notes',
      'Payments',
      'title',
    ];

    const navButtons = screen
      .getAllByRole('button')
      .map((btn) => btn.textContent?.trim())
      .filter((text): text is string => Boolean(text && expectedOrder.includes(text)));

    // Deduplicate consecutive or mobile/desktop duplicates by taking first occurrence order
    const uniqueOrder = Array.from(new Set(navButtons));
    expect(uniqueOrder).toEqual(expectedOrder);
  });
});
