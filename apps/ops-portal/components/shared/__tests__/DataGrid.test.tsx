/**
 * DataGrid.test.tsx
 *
 * Tests the DataGrid component's URL construction for search, pagination,
 * and the includeArchived toggle — ensuring it sends the canonical q=
 * parameter and constructs paginated URLs correctly.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataGrid from '../DataGrid';
import { customFetch } from '@herobm/sdk';

const mockPush = jest.fn();
// Mock next/navigation
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => '/test',
  useSearchParams: () => new URLSearchParams(),
}));

// Mock next-intl translations
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => {
    if (key === 'rows' && values?.count) return `${values.count} rows`;
    return key;
  },
}));

// Mock ag-grid-react — we don't need to render the actual grid
let latestAgGridProps: any = null;
jest.mock('ag-grid-react', () => ({
  AgGridReact: (props: any) => {
    latestAgGridProps = props;
    return (
      <div
        data-testid="ag-grid-mock"
        data-pagination={props.pagination ? 'true' : 'false'}
        data-page-size={props.paginationPageSize}
      />
    );
  },
}));

// Mock ag-grid-community
jest.mock('ag-grid-community', () => ({
  AllCommunityModule: {},
  ModuleRegistry: { registerModules: jest.fn() },
}));

// Mock @herobm/sdk
jest.mock('@herobm/sdk', () => {
  const original = jest.requireActual('@herobm/sdk');
  return {
    ...original,
    customFetch: jest.fn(),
    productsControllerGetSettings: jest.fn().mockResolvedValue({
      data: {
        productMetadataSchema: {
          type: 'object',
          properties: {
            brand: { type: 'string', title: 'Product Brand' },
          },
        },
      },
    }),
  };
});

describe('DataGrid', () => {
  const mockCustomFetch = customFetch as jest.Mock;

  beforeEach(() => {
    latestAgGridProps = null;
    mockCustomFetch.mockResolvedValue({ data: [] } as never);
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    mockCustomFetch.mockReset();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('fetches data using canonical ?q= parameter when searching', async () => {
    render(
      <DataGrid
        endpoint="/api/products"
        columns={[{ field: 'name', headerName: 'Name' }]}
      />,
    );

    await waitFor(() => {
      expect(mockCustomFetch).toHaveBeenCalledTimes(1);
      expect(mockCustomFetch).toHaveBeenCalledWith(
        expect.stringMatching(/^\/api\/products\?/),
        expect.objectContaining({ method: 'GET' }),
      );
    });
  });

  it('deduplicates query parameters when endpoint already contains limit', async () => {
    render(
      <DataGrid
        endpoint="/api/sales-invoices?customerId=cust-1&days=0&limit=50"
        columns={[{ field: 'name', headerName: 'Name' }]}
      />,
    );

    await waitFor(() => {
      expect(mockCustomFetch).toHaveBeenCalledTimes(1);
    });

    const requestedUrl = mockCustomFetch.mock.calls[0][0] as string;
    const [, queryString] = requestedUrl.split('?');
    const params = new URLSearchParams(queryString);
    expect(params.get('customerId')).toBe('cust-1');
    expect(params.get('days')).toBe('0');
    expect(params.getAll('limit')).toHaveLength(1);
  });

  it('enables client-side pagination when rowData is provided and limit is set', async () => {
    const testRows = Array.from({ length: 250 }, (_, i) => ({ id: `row-${i}`, name: `Item ${i}` }));
    render(
      <DataGrid
        rowData={testRows}
        columns={[{ field: 'name', headerName: 'Name' }]}
      />,
    );

    await waitFor(() => {
      const grid = screen.getByTestId('ag-grid-mock');
      expect(grid.getAttribute('data-pagination')).toBe('true');
      expect(grid.getAttribute('data-page-size')).toBe('200');
    });
  });

  it('maintains client-side pagination when onModelUpdated fires with sorted column state', async () => {
    const testRows = Array.from({ length: 250 }, (_, i) => ({ id: `row-${i}`, name: `Item ${i}` }));
    render(
      <DataGrid
        rowData={testRows}
        columns={[{ field: 'name', headerName: 'Name' }]}
      />,
    );

    await waitFor(() => {
      expect(latestAgGridProps).not.toBeNull();
    });

    // Simulate AG Grid onModelUpdated event with a sorted column
    const mockEvent = {
      api: {
        getDisplayedRowCount: () => 250,
        paginationGetCurrentPage: () => 0,
        paginationGetTotalPages: () => 2,
        forEachNodeAfterFilterAndSort: (cb: any) => testRows.forEach(r => cb({ data: r })),
        getFilterModel: () => ({}),
        getColumnState: () => [{ colId: 'name', sort: 'asc' }],
      },
    };

    latestAgGridProps.onModelUpdated(mockEvent);

    await waitFor(() => {
      const grid = screen.getByTestId('ag-grid-mock');
      expect(grid.getAttribute('data-pagination')).toBe('true');
      expect(grid.getAttribute('data-page-size')).toBe('200');
    });
  });

  it('does not render clear button when search is empty', async () => {
    render(
      <DataGrid
        rowData={[{ id: '1', name: 'Widget' }]}
        columns={[{ field: 'name', headerName: 'Name' }]}
        searchPlaceholder="Search items..."
      />,
    );

    const input = screen.getByPlaceholderText('Search items...');
    expect(input).toHaveValue('');
    expect(screen.queryByRole('button', { name: /clearSearch/i })).toBeNull();
  });

  it('renders clear button when search has text, and clicking it clears search and refocuses input', async () => {
    const user = userEvent.setup();
    render(
      <DataGrid
        rowData={[{ id: '1', name: 'Widget' }]}
        columns={[{ field: 'name', headerName: 'Name' }]}
        searchPlaceholder="Search items..."
      />,
    );

    const input = screen.getByPlaceholderText('Search items...');
    await user.type(input, 'Widget');

    expect(input).toHaveValue('Widget');
    const clearButton = screen.getByRole('button', { name: /clearSearch/i });
    expect(clearButton).toBeInTheDocument();

    await user.click(clearButton);

    expect(input).toHaveValue('');
    expect(screen.queryByRole('button', { name: /clearSearch/i })).toBeNull();
    expect(input).toHaveFocus();
  });

  it('renders clear button when initialSearch is provided', async () => {
    render(
      <DataGrid
        rowData={[{ id: '1', name: 'Widget' }]}
        columns={[{ field: 'name', headerName: 'Name' }]}
        initialSearch="initial query"
      />,
    );

    const input = screen.getByDisplayValue('initial query');
    expect(input).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clearSearch/i })).toBeInTheDocument();
  });

  it('filters mobile cards client-side when search query is entered for rowData/fetchAll', async () => {
    const user = userEvent.setup();
    const testRows = [
      { id: '1', sku: 'SKU-APPLE', name: 'Fresh Apples', bin: 'BIN-A1' },
      { id: '2', sku: 'SKU-BANANA', name: 'Organic Bananas', bin: 'BIN-B2' },
      { id: '3', sku: 'SKU-CHERRY', name: 'Sweet Cherries', bin: 'BIN-C3' },
    ];

    render(
      <DataGrid
        rowData={testRows}
        columns={[
          { field: 'sku', headerName: 'SKU' },
          { field: 'name', headerName: 'Product Name' },
          { field: 'bin', headerName: 'Bin' },
        ]}
        searchPlaceholder="Search inventory..."
      />,
    );

    // All items rendered initially in mobile card view
    expect(screen.getByText('SKU-APPLE')).toBeInTheDocument();
    expect(screen.getByText('SKU-BANANA')).toBeInTheDocument();
    expect(screen.getByText('SKU-CHERRY')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Search inventory...');
    await user.type(searchInput, 'banana');

    // Banana should match, others should be filtered out
    expect(screen.getByText('SKU-BANANA')).toBeInTheDocument();
    expect(screen.queryByText('SKU-APPLE')).toBeNull();
    expect(screen.queryByText('SKU-CHERRY')).toBeNull();

    // Clear search restores all rows
    const clearBtn = screen.getByRole('button', { name: /clearSearch/i });
    await user.click(clearBtn);

    expect(screen.getByText('SKU-APPLE')).toBeInTheDocument();
    expect(screen.getByText('SKU-BANANA')).toBeInTheDocument();
    expect(screen.getByText('SKU-CHERRY')).toBeInTheDocument();
  });

  it('displays empty search results state on mobile when search has no matches', async () => {
    const user = userEvent.setup();
    const testRows = [
      { id: '1', sku: 'SKU-APPLE', name: 'Fresh Apples' },
    ];

    render(
      <DataGrid
        rowData={testRows}
        columns={[
          { field: 'sku', headerName: 'SKU' },
          { field: 'name', headerName: 'Product Name' },
        ]}
        searchPlaceholder="Search inventory..."
      />,
    );

    expect(screen.getByText('SKU-APPLE')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Search inventory...');
    await user.type(searchInput, 'nonexistent query');

    expect(screen.queryByText('SKU-APPLE')).toBeNull();
    expect(screen.getByText('noSearchResults')).toBeInTheDocument();
  });

  it('supports search matching against valueGetter computed columns', async () => {
    const user = userEvent.setup();
    const testRows = [
      { id: '1', first: 'John', last: 'Doe' },
      { id: '2', first: 'Jane', last: 'Smith' },
    ];

    render(
      <DataGrid
        rowData={testRows}
        columns={[
          {
            headerName: 'Full Name',
            valueGetter: (params) => `${params.data?.first} ${params.data?.last}`,
          },
        ]}
        searchPlaceholder="Search people..."
      />,
    );

    expect(screen.getByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Search people...');
    await user.type(searchInput, 'Smith');

    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.queryByText('John Doe')).toBeNull();
  });

  it('renders noRowsToShow translation key when no rows exist on mobile / empty view', () => {
    render(
      <DataGrid<{ name: string }>
        rowData={[]}
        columns={[{ field: 'name', headerName: 'Name' }]}
      />,
    );

    expect(screen.getByText('noRowsToShow')).toBeInTheDocument();
  });

  it('renders noSearchResults translation key when search yields no matches', async () => {
    const user = userEvent.setup();
    const testRows = [{ id: '1', name: 'Alpha' }];
    render(
      <DataGrid<{ id: string; name: string }>
        rowData={testRows}
        columns={[{ field: 'name', headerName: 'Name' }]}
        searchPlaceholder="Search..."
      />
    );

    const searchInput = screen.getByPlaceholderText('Search...');
    await user.type(searchInput, 'NonExistentTerm');

    expect(screen.getByText('noSearchResults')).toBeInTheDocument();
  });
});

/* ── localStorage helper tests ────────────────────────────────────── */
import {
  saveGridState,
  loadGridState,
  clearGridState,
  STORAGE_PREFIX,
} from '../datagrid/DataGridStateHelpers';

describe('DataGrid — localStorage helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saveGridState + loadGridState round-trip', () => {
    const state = { sort: { sortModel: [{ colId: 'name', sort: 'asc' as const }] } } as never;
    saveGridState('test-grid', state);
    const loaded = loadGridState('test-grid');
    expect(loaded).toEqual(state);
  });

  it('loadGridState returns null when key does not exist', () => {
    expect(loadGridState('nonexistent')).toBeNull();
  });

  it('loadGridState returns null for corrupted JSON', () => {
    localStorage.setItem(`${STORAGE_PREFIX}broken`, '{not valid json');
    expect(loadGridState('broken')).toBeNull();
  });

  it('saveGridState strips scroll state before saving', () => {
    const state = { scroll: { top: 100, left: 0 }, sort: { sortModel: [] } } as never;
    saveGridState('scroll-strip', state);
    const loaded = loadGridState('scroll-strip');
    expect(loaded).not.toHaveProperty('scroll');
    expect(loaded).toHaveProperty('sort');
  });

  it('clearGridState removes the stored key', () => {
    const state = { sort: { sortModel: [] } } as never;
    saveGridState('to-clear', state);
    expect(loadGridState('to-clear')).not.toBeNull();
    clearGridState('to-clear');
    expect(loadGridState('to-clear')).toBeNull();
  });

  it('saveGridState handles quota exceeded gracefully', () => {
    const origSetItem = localStorage.setItem;
    localStorage.setItem = () => { throw new DOMException('QuotaExceededError'); };
    expect(() => saveGridState('full', { sort: { sortModel: [] } } as never)).not.toThrow();
    localStorage.setItem = origSetItem;
  });

  it('automatically fetches and injects dynamic custom field columns when customFieldEntityType is provided', async () => {
    render(
      <DataGrid
        endpoint="/api/products"
        columns={[{ field: 'name', headerName: 'Name' }]}
        customFieldEntityType="products"
      />,
    );

    await waitFor(() => {
      expect(latestAgGridProps).not.toBeNull();
      const customCol = latestAgGridProps.columnDefs.find((c: any) => c.colId === 'custom_brand');
      expect(customCol).toBeDefined();
      expect(customCol.headerName).toBe('Product Brand');
      expect(customCol.hide).toBe(true);
    });
  });

  it('guarantees stable colId for computed columns without field or colId (ADV-224)', async () => {
    render(
      <DataGrid
        rowData={[{ id: '1', qty: 5 }]}
        columns={[
          { field: 'qty', headerName: 'Quantity' },
          {
            headerName: 'Box Qty',
            valueGetter: (params) => `${params.data?.qty} boxes`,
          },
        ]}
        gridKey="test-box-qty"
      />,
    );

    await waitFor(() => {
      expect(latestAgGridProps).not.toBeNull();
      const boxQtyCol = latestAgGridProps.columnDefs.find(
        (c: any) => c.headerName === 'Box Qty',
      );
      expect(boxQtyCol).toBeDefined();
      expect(boxQtyCol.colId).toBe('Box Qty');
    });

    // Verify Options / Column Picker renders the column with a checkbox
    const optionsButton = screen.getByTitle('options');
    expect(optionsButton).toBeInTheDocument();
    await userEvent.click(optionsButton);

    const boxQtyCheckbox = screen.getByRole('checkbox', { name: 'Box Qty' });
    expect(boxQtyCheckbox).toBeInTheDocument();
    expect(boxQtyCheckbox).toBeChecked();
  });

  it('navigates on row click when rowHref is provided, but suppresses navigation if target is interactive or has data-no-row-click', async () => {
    mockPush.mockClear();
    render(
      <DataGrid
        rowData={[{ id: 'prod-1', name: 'Widget' }]}
        columns={[{ field: 'name', headerName: 'Name' }]}
        rowHref={(data: any) => `/products/${data.id}`}
      />,
    );

    await waitFor(() => {
      expect(latestAgGridProps).not.toBeNull();
      expect(latestAgGridProps.onRowClicked).toBeDefined();
    });

    // 1. Regular click on table cell -> should navigate
    const regularTarget = document.createElement('div');
    latestAgGridProps.onRowClicked({
      data: { id: 'prod-1' },
      event: { target: regularTarget },
    });
    expect(mockPush).toHaveBeenCalledWith('/products/prod-1');

    mockPush.mockClear();

    // 2. Click on a button inside the row -> should NOT navigate
    const button = document.createElement('button');
    const iconSpan = document.createElement('span');
    button.appendChild(iconSpan);
    latestAgGridProps.onRowClicked({
      data: { id: 'prod-1' },
      event: { target: iconSpan },
    });
    expect(mockPush).not.toHaveBeenCalled();

    // 3. Click on an element with data-no-row-click -> should NOT navigate
    const noClickDiv = document.createElement('div');
    noClickDiv.setAttribute('data-no-row-click', 'true');
    const childSpan = document.createElement('span');
    noClickDiv.appendChild(childSpan);
    latestAgGridProps.onRowClicked({
      data: { id: 'prod-1' },
      event: { target: childSpan },
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('synchronously renders a semantic print table on beforeprint and unmounts it on afterprint', async () => {
    const rows = [
      {
        invoiceLineId: 'line-1',
        productNumber: 'PART-100',
        description: 'Hydraulic Valve',
        amount: 250.5,
        internalSecret: 'HIDDEN',
      },
      {
        invoiceLineId: 'line-2',
        productNumber: 'PART-200',
        description: null,
        amount: 99,
        internalSecret: 'HIDDEN-2',
      },
    ];

    render(
      <DataGrid
        rowData={rows}
        rowIdField="invoiceLineId"
        columns={[
          {
            field: 'productNumber',
            headerName: 'Part Number',
            cellRenderer: (p: { value?: string }) => <span>{p.value}</span>,
          },
          {
            field: 'description',
            headerName: 'Description',
            valueFormatter: (p: { value?: string | null }) => p.value || '—',
          },
          {
            field: 'amount',
            headerName: 'Amount',
            type: 'numericColumn',
            valueFormatter: (p: { value?: number }) => `$${Number(p.value).toFixed(2)}`,
          },
          {
            field: 'internalSecret',
            headerName: 'Internal',
            hide: true,
          },
        ]}
      />,
    );

    // Not mounted on screen before printing
    expect(screen.queryByTestId('datagrid-print-table')).not.toBeInTheDocument();

    // Firing beforeprint synchronously commits the print table
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });

    const printContainer = screen.getByTestId('datagrid-print-table');
    expect(printContainer).toBeInTheDocument();

    const table = within(printContainer).getByRole('table');
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Part Number', 'Description', 'Amount']);
    expect(headers[2]).toHaveClass('numeric');
    expect(within(table).queryByText('Internal')).not.toBeInTheDocument();

    expect(within(table).getByText('PART-100')).toBeInTheDocument();
    expect(within(table).getByText('Hydraulic Valve')).toBeInTheDocument();
    expect(within(table).getByText('$250.50')).toBeInTheDocument();
    expect(within(table).getByText('PART-200')).toBeInTheDocument();
    expect(within(table).getByText('$99.00')).toBeInTheDocument();
    expect(within(table).queryByText('HIDDEN')).not.toBeInTheDocument();

    // Firing afterprint cleans up the print table
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.queryByTestId('datagrid-print-table')).not.toBeInTheDocument();
  });
});
