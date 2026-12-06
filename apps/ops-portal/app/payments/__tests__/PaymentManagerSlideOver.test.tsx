import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import PaymentManagerSlideOver from '../PaymentManagerSlideOver';
import * as api from '@herobm/sdk';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/payments',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string) => key;
    t.has = () => true;
    return t;
  },
}));

const MOCK_GL_SETTINGS = {
  defaultBankAccountId: 'gl-bank-default',
  defaultOtcCashAccountId: 'gl-otc-cash',
  defaultOtcCardAccountId: 'gl-otc-card',
};

jest.mock('@/components/SettingsProvider', () => ({
  useSettings: () => ({
    baseCurrency: 'AUD',
    app: {},
    gl: MOCK_GL_SETTINGS,
  }),
}));

jest.mock('@/components/shared/AuthGate', () => ({
  useAuth: () => ({
    permissions: [{ resource: 'payments', action: 'read' }, { resource: 'payments', action: 'write' }],
  }),
}));

jest.mock('@/hooks/useDocumentTitle', () => ({
  useDocumentTitle: jest.fn(),
}));

jest.mock('@herobm/sdk', () => ({
  __esModule: true,
  setSdkConfig: jest.fn(),
  pdfTemplatesControllerRunHook: jest.fn(),
  pdfTemplatesControllerGetAssignments: jest.fn().mockResolvedValue({ data: [] }),
  macrosControllerFindAll: jest.fn().mockResolvedValue({ data: [] }),
  paymentsControllerFindOne: jest.fn(),
  suppliersControllerFindOne: jest.fn().mockResolvedValue({
    data: {
      vendorId: 'vend-1',
      vendorNumber: 'VEND-001',
      name: 'Apex Industrial Supplies',
      emailAddress1: 'accounts@apex.com',
      contacts: [],
    },
  }),
  customersControllerFindOne: jest.fn().mockResolvedValue({
    data: {
      customerId: 'cust-1',
      customerNumber: 'CUST-001',
      name: 'Acme Commercial Ltd',
      emailAddress1: 'accounts@acme.com',
      contacts: [],
    },
  }),
  glControllerGetJournalEntryBySource: jest.fn().mockResolvedValue({ data: null }),
  glControllerGetAccounts: jest.fn().mockResolvedValue({
    data: [
      { glAccountId: 'gl-bank-default', accountCode: '1021', name: 'Operating Account', currencyCode: 'AUD', isGroup: false, isActive: true },
      { glAccountId: 'gl-otc-cash', accountCode: '1010', name: 'Cash Till', currencyCode: 'AUD', isGroup: false, isActive: true },
      { glAccountId: 'gl-otc-card', accountCode: '1025', name: 'Card Clearing', currencyCode: 'AUD', isGroup: false, isActive: true },
    ],
  }),
  customersControllerFindAll: jest.fn().mockResolvedValue({
    data: { data: [{ customerId: 'cust-1', name: 'Acme Commercial Ltd', customerNumber: 'CUST-001', currencyCode: 'AUD' }] },
  }),
  paymentsControllerCreate: jest.fn().mockResolvedValue({ data: { paymentId: 'pmt-created-1' } }),
  paymentsControllerAllocate: jest.fn().mockResolvedValue({ data: { success: true } }),
  paymentsControllerSubmit: jest.fn().mockResolvedValue({ data: { success: true } }),
  invoiceDetailControllerGetSalesInvoicesGlobal: jest.fn().mockResolvedValue({ data: [] }),
  purchasingControllerFindAllInvoices: jest.fn().mockResolvedValue({ data: [] }),
  paymentsControllerEmailDocument: jest.fn().mockResolvedValue({ data: { success: true } }),
}));

describe('PaymentManagerSlideOver', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders Print Remittance and Email Remittance buttons for supplier payment', async () => {
    (api.paymentsControllerFindOne as jest.Mock).mockResolvedValue({
      data: {
        paymentId: 'pmt-1',
        paymentNumber: 'PMT-20260822-0001',
        paymentType: 'supplier_payment',
        partyId: 'vend-1',
        partyName: 'Apex Industrial Supplies',
        paymentDate: '2026-08-22T00:00:00Z',
        modeOfPayment: 'EFT',
        totalAmount: '1450.00',
        unallocatedAmount: '0.00',
        stateCode: 'submitted',
        currencyCode: 'AUD',
        glAccountBank: 'gl-bank-1',
        allocations: [],
      },
    });

    render(
      <PaymentManagerSlideOver
        paymentId="pmt-1"
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Print Remittance')).toBeInTheDocument();
      expect(screen.getByText('Email Remittance')).toBeInTheDocument();
    });
  });

  it('opens email remittance advice dialog when Email Remittance button is clicked', async () => {
    (api.paymentsControllerFindOne as jest.Mock).mockResolvedValue({
      data: {
        paymentId: 'pmt-1',
        paymentNumber: 'PMT-20260822-0001',
        paymentType: 'supplier_payment',
        partyId: 'vend-1',
        partyName: 'Apex Industrial Supplies',
        paymentDate: '2026-08-22T00:00:00Z',
        modeOfPayment: 'EFT',
        totalAmount: '1450.00',
        unallocatedAmount: '0.00',
        stateCode: 'submitted',
        currencyCode: 'AUD',
        glAccountBank: 'gl-bank-1',
        allocations: [],
      },
    });

    render(
      <PaymentManagerSlideOver
        paymentId="pmt-1"
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Email Remittance')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Email Remittance'));

    await waitFor(() => {
      expect(screen.getByText('Email Remittance Advice')).toBeInTheDocument();
    });
  });

  it('renders Print Receipt and Email Receipt buttons for customer payment', async () => {
    (api.paymentsControllerFindOne as jest.Mock).mockResolvedValue({
      data: {
        paymentId: 'pmt-2',
        paymentNumber: 'REC-20260822-0002',
        paymentType: 'customer_receipt',
        partyId: 'cust-1',
        partyName: 'Acme Commercial Ltd',
        paymentDate: '2026-08-22T00:00:00Z',
        modeOfPayment: 'Credit Card',
        totalAmount: '1450.00',
        unallocatedAmount: '0.00',
        stateCode: 'submitted',
        currencyCode: 'AUD',
        glAccountBank: 'gl-bank-1',
        allocations: [],
      },
    });

    render(
      <PaymentManagerSlideOver
        paymentId="pmt-2"
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Print Receipt')).toBeInTheDocument();
      expect(screen.getByText('Email Receipt')).toBeInTheDocument();
    });
  });

  it('opens email payment receipt dialog when Email Receipt button is clicked', async () => {
    (api.paymentsControllerFindOne as jest.Mock).mockResolvedValue({
      data: {
        paymentId: 'pmt-2',
        paymentNumber: 'REC-20260822-0002',
        paymentType: 'customer_receipt',
        partyId: 'cust-1',
        partyName: 'Acme Commercial Ltd',
        paymentDate: '2026-08-22T00:00:00Z',
        modeOfPayment: 'Credit Card',
        totalAmount: '1450.00',
        unallocatedAmount: '0.00',
        stateCode: 'submitted',
        currencyCode: 'AUD',
        glAccountBank: 'gl-bank-1',
        allocations: [],
      },
    });

    render(
      <PaymentManagerSlideOver
        paymentId="pmt-2"
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Email Receipt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Email Receipt'));

    await waitFor(() => {
      expect(screen.getByText('Email Payment Receipt')).toBeInTheDocument();
    });
  });

  it('pre-fills GL Bank Account from settings by payment mode and transitions to allocation after create', async () => {
    const onSaved = jest.fn();

    render(
      <PaymentManagerSlideOver
        paymentId={null}
        onClose={jest.fn()}
        onSaved={onSaved}
      />,
    );

    // Wait for bank accounts dropdown to load
    await waitFor(() => {
      expect(screen.getByText('1021 — Operating Account')).toBeInTheDocument();
    });

    const selects = document.querySelectorAll('select');
    const modeSelect = selects[1];
    const bankSelect = selects[2];

    // Default EFT mode -> defaultBankAccountId
    expect(bankSelect.value).toBe('gl-bank-default');

    // Switch to Cash -> defaultOtcCashAccountId
    fireEvent.change(modeSelect, { target: { value: 'Cash' } });
    expect(bankSelect.value).toBe('gl-otc-cash');

    // Switch to Credit Card -> defaultOtcCardAccountId
    fireEvent.change(modeSelect, { target: { value: 'Credit Card' } });
    expect(bankSelect.value).toBe('gl-otc-card');

    // Manual override is preserved when changing mode again
    fireEvent.change(bankSelect, { target: { value: 'gl-bank-default' } });
    fireEvent.change(modeSelect, { target: { value: 'Cash' } });
    expect(bankSelect.value).toBe('gl-bank-default');

    // Submit form -> calls onSaved(false, createdPaymentId)
    const amountInput = screen.getByPlaceholderText('manager.placeholders.amount');
    fireEvent.change(amountInput, { target: { value: '250.00' } });

    const form = document.getElementById('create-payment-form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(api.paymentsControllerCreate).toHaveBeenCalled();
      expect(onSaved).toHaveBeenCalledWith(false, 'pmt-created-1');
    });
  });

  it('scopes OTC bank defaults by payment type and re-evaluates on type change', async () => {
    render(
      <PaymentManagerSlideOver
        paymentId={null}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('1021 — Operating Account')).toBeInTheDocument();
    });

    const selects = document.querySelectorAll('select');
    const typeSelect = selects[0];
    const modeSelect = selects[1];
    const bankSelect = selects[2];

    // Customer receipt + Credit Card -> OTC Card clearing account
    fireEvent.change(modeSelect, { target: { value: 'Credit Card' } });
    expect(bankSelect.value).toBe('gl-otc-card');

    // Switch to Supplier Payment + Credit Card -> leaves blank (does not use inbound EFTPOS clearing)
    fireEvent.change(typeSelect, { target: { value: 'supplier_payment' } });
    expect(bankSelect.value).toBe('');

    // Supplier Payment + Cash -> falls back to defaultBankAccountId (not OTC cash till)
    fireEvent.change(modeSelect, { target: { value: 'Cash' } });
    expect(bankSelect.value).toBe('gl-bank-default');

    // Switch to Customer Refund + Cash -> OTC cash till
    fireEvent.change(typeSelect, { target: { value: 'customer_refund' } });
    expect(bankSelect.value).toBe('gl-otc-cash');
  });

  it('auto-allocates oldest invoices first and supports Save & Submit on a draft payment', async () => {
    (api.paymentsControllerFindOne as jest.Mock).mockResolvedValue({
      data: {
        paymentId: 'pmt-draft-1',
        paymentNumber: 'REC-20260822-0010',
        paymentType: 'customer_receipt',
        partyId: 'cust-1',
        partyName: 'Acme Commercial Ltd',
        paymentDate: '2026-08-22T00:00:00Z',
        modeOfPayment: 'EFT',
        totalAmount: '150.00',
        unallocatedAmount: '150.00',
        stateCode: 'draft',
        currencyCode: 'AUD',
        glAccountBank: 'gl-bank-default',
        allocations: [],
      },
    });

    (api.invoiceDetailControllerGetSalesInvoicesGlobal as jest.Mock).mockResolvedValue({
      data: [
        {
          invoiceId: 'inv-newer',
          invoiceNumber: 'INV-002',
          totalAmount: '100.00',
          outstandingAmount: '100.00',
          invoiceDate: '2026-08-10',
          stateCode: 'issued',
        },
        {
          invoiceId: 'inv-older',
          invoiceNumber: 'INV-001',
          totalAmount: '100.00',
          outstandingAmount: '100.00',
          invoiceDate: '2026-08-01',
          stateCode: 'issued',
        },
      ],
    });

    render(
      <PaymentManagerSlideOver
        paymentId="pmt-draft-1"
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    const autoBtn = await screen.findByText('manager.buttons.autoAllocate');
    fireEvent.click(autoBtn);

    const saveAndSubmitBtn = screen.getByText('manager.buttons.saveAndSubmit');
    await waitFor(() => {
      expect(saveAndSubmitBtn).not.toBeDisabled();
    });

    fireEvent.click(saveAndSubmitBtn);

    await waitFor(() => {
      expect(api.paymentsControllerAllocate).toHaveBeenCalledWith('pmt-draft-1', {
        allocations: expect.arrayContaining([
          expect.objectContaining({ referenceId: 'inv-older', allocatedAmount: 100 }),
          expect.objectContaining({ referenceId: 'inv-newer', allocatedAmount: 50 }),
        ]),
      });
      expect(api.paymentsControllerSubmit).toHaveBeenCalledWith('pmt-draft-1');
    });
  });
});
