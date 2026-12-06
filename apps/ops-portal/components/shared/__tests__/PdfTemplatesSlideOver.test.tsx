import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import * as api from '@herobm/sdk';
import {
  CUSTOMER_GROUP_REPORT_HOOKS,
  SUPPLIER_GROUP_REPORT_HOOKS,
} from '@herobm/shared';
import PdfTemplatesSlideOver from '../PdfTemplatesSlideOver';

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string, params?: Record<string, string>) => {
    if (ns === 'common' && key === 'options.inheritValue') {
      return `Inherit: ${params?.label} (${params?.source})`;
    }
    if (ns === 'common' && key === 'options.none') {
      return 'None';
    }
    if (key === 'systemDefault') return 'System Default';
    if (key === 'pdfTemplatesTitle') return 'PDF Template Overrides';
    if (key === 'pdfTemplatesDescription') return 'Override description';
    if (key === 'save') return 'Save';
    if (key === 'cancel') return 'Cancel';
    return key;
  },
}));

jest.mock('react-hot-toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/lib/api', () => ({
  reportError: jest.fn(),
}));

const mockTemplates: api.ReportDto[] = [
  {
    id: 'tmpl-sys-inv',
    slug: 'sales-invoice-template',
    name: 'Standard Sales Invoice',
    template: '',
    contexts: ['sales-invoice'],
    isSystem: true,
  },
  {
    id: 'tmpl-exp-inv',
    slug: 'export-sales-invoice',
    name: 'Export Sales Invoice',
    template: '',
    contexts: ['sales-invoice'],
    isSystem: false,
  },
  {
    id: 'tmpl-sys-po',
    slug: 'purchase-order',
    name: 'Standard Purchase Order',
    template: '',
    contexts: ['purchase-order'],
    isSystem: true,
  },
  {
    id: 'tmpl-imp-po',
    slug: 'import-purchase-order',
    name: 'Import Purchase Order',
    template: '',
    contexts: ['purchase-order'],
    isSystem: false,
  },
  {
    id: 'tmpl-theme',
    slug: 'theme-customer',
    name: 'Internal Theme',
    template: '',
    contexts: ['theme'],
    isSystem: true,
  },
];

const mockAssignments: api.HookAssignmentDto[] = [
  {
    hookSlug: 'sales-invoice',
    reportId: 'tmpl-sys-inv',
    contextSlug: 'sales-invoice',
  },
  {
    hookSlug: 'purchase-order',
    reportId: 'tmpl-sys-po',
    contextSlug: 'purchase-order',
  },
];

describe('PdfTemplatesSlideOver', () => {
  const mockOnClose = jest.fn();
  const mockOnSave = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockOnSave.mockResolvedValue(undefined);
  });

  it('does not render when closed', () => {
    render(
      <PdfTemplatesSlideOver
        isOpen={false}
        onClose={mockOnClose}
        groupType="customer"
        ownerLabel="EXP — Export"
        data={{ customerGroupId: 'g-1', pdfTemplateOverrides: {} }}
        onSave={mockOnSave}
        templates={mockTemplates}
        systemAssignments={mockAssignments}
      />,
    );
    expect(screen.queryByText('PDF Template Overrides')).not.toBeInTheDocument();
  });

  it('renders exactly the 8 customer-scoped hooks, filters options by context, and displays inherited system default', () => {
    render(
      <PdfTemplatesSlideOver
        isOpen={true}
        onClose={mockOnClose}
        groupType="customer"
        ownerLabel="EXP — Export"
        data={{ customerGroupId: 'g-1', pdfTemplateOverrides: {} }}
        onSave={mockOnSave}
        templates={mockTemplates}
        systemAssignments={mockAssignments}
      />,
    );

    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects).toHaveLength(CUSTOMER_GROUP_REPORT_HOOKS.length);
    expect(CUSTOMER_GROUP_REPORT_HOOKS.length).toBe(8);

    // Find the Sales Invoice select (the one whose first option has Standard Sales Invoice)
    const invoiceSelect = selects.find((s) =>
      s.options[0]?.textContent?.includes('Standard Sales Invoice'),
    );
    expect(invoiceSelect).toBeDefined();
    expect(invoiceSelect!.options[0].textContent).toBe(
      'Inherit: Standard Sales Invoice (System Default)',
    );

    // Only sales-invoice templates appear as selectable options (excludes PO & internal themes)
    const optionLabels = Array.from(invoiceSelect!.options).map((o) => o.textContent);
    expect(optionLabels).toContain('Standard Sales Invoice');
    expect(optionLabels).toContain('Export Sales Invoice');
    expect(optionLabels).not.toContain('Standard Purchase Order');
    expect(optionLabels).not.toContain('Internal Theme');
  });

  it('renders exactly the 4 supplier-scoped hooks for supplier groups', () => {
    render(
      <PdfTemplatesSlideOver
        isOpen={true}
        onClose={mockOnClose}
        groupType="supplier"
        ownerLabel="IMP — Import"
        data={{ supplierGroupId: 'sg-1', pdfTemplateOverrides: {} }}
        onSave={mockOnSave}
        templates={mockTemplates}
        systemAssignments={mockAssignments}
      />,
    );

    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects).toHaveLength(SUPPLIER_GROUP_REPORT_HOOKS.length);
    expect(SUPPLIER_GROUP_REPORT_HOOKS.length).toBe(4);
    expect(screen.getByText('purchase-order')).toBeInTheDocument();
    expect(screen.queryByText('sales-invoice')).not.toBeInTheDocument();
  });

  it('submits updated override and explicitly sends null when clearing an existing override', async () => {
    render(
      <PdfTemplatesSlideOver
        isOpen={true}
        onClose={mockOnClose}
        groupType="customer"
        ownerLabel="EXP — Export"
        data={{
          customerGroupId: 'g-1',
          groupCode: 'EXP',
          pdfTemplateOverrides: {
            'sales-invoice': 'tmpl-exp-inv',
          },
        }}
        onSave={mockOnSave}
        templates={mockTemplates}
        systemAssignments={mockAssignments}
      />,
    );

    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    const invoiceSelect = selects.find((s) => s.value === 'tmpl-exp-inv');
    expect(invoiceSelect).toBeDefined();

    // Clear the existing override back to Inherit ('')
    fireEvent.change(invoiceSelect!, { target: { value: '' } });

    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });

    const savedPayload = mockOnSave.mock.calls[0][0];
    expect(savedPayload.pdfTemplateOverrides['sales-invoice']).toBeNull();
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });
});
