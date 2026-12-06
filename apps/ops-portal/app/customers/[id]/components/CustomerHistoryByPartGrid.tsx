'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ColDef } from 'ag-grid-community';
import DetailTabGrid from '@/components/shared/DetailTabGrid';
import { Button } from '@/components/shared/Button';
import { formatLocalDate } from '@/lib/date';
import { formatAmount } from '@/lib/currency';
import { useSettings } from '@/components/SettingsProvider';

export interface ViewModeOption<T extends string> {
  value: T;
  label: string;
}

export function ViewModeTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: ViewModeOption<T>[];
}) {
  return (
    <div
      role="tablist"
      className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Button
            key={opt.value}
            type="button"
            variant="ghost"
            size="xs"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
              active
                ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            {opt.label}
          </Button>
        );
      })}
    </div>
  );
}

interface OrderLineRow {
  salesOrderLineId: string;
  salesOrderId: string;
  orderNumber?: string | null;
  customerOrderNumber?: string | null;
  orderDate?: string | number | Date | null;
  stateCode?: string | null;
  productId?: string | null;
  productNumber?: string | null;
  productDescription?: string | null;
  quantity?: string | number | null;
  unitOfMeasure?: string | null;
  pricePerUnit?: string | number | null;
  totalAmount?: string | number | null;
  currencyCode?: string | null;
}

interface InvoiceLineRow {
  invoiceLineId: string;
  invoiceId: string;
  salesOrderId?: string | null;
  invoiceNumber?: string | null;
  orderNumber?: string | null;
  invoiceDate?: string | number | Date | null;
  createdOn?: string | number | Date | null;
  stateCode?: string | null;
  productId?: string | null;
  productNumber?: string | null;
  description?: string | null;
  quantityInvoiced?: string | number | null;
  pricePerUnit?: string | number | null;
  amount?: string | number | null;
  currencyCode?: string | null;
}

export function CustomerOrdersByPartGrid({
  customerId,
  customerNumber,
  headerActions,
}: {
  customerId: string;
  customerNumber?: string | null;
  headerActions?: React.ReactNode;
}) {
  const tViews = useTranslations('customers.historyViews');
  const tStates = useTranslations('common.states');
  const { baseCurrency } = useSettings();

  const columns = useMemo<ColDef<OrderLineRow>[]>(
    () => [
      {
        field: 'productNumber',
        headerName: tViews('columns.partNumber'),
        width: 150,
        pinned: 'left',
        cellRenderer: (p: { value?: string | null; data?: OrderLineRow }) => {
          if (!p.value) return '—';
          if (!p.data?.productId) {
            return <span className="font-mono">{p.value}</span>;
          }
          return (
            <Link
              href={`/products/${p.data.productId}`}
              className="font-semibold text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: 'productDescription',
        headerName: tViews('columns.description'),
        minWidth: 200,
        flex: 1.4,
        valueFormatter: (p: { value?: string | null }) => p.value || '—',
      },
      {
        field: 'orderNumber',
        headerName: tViews('columns.orderNumber'),
        width: 145,
        cellRenderer: (p: { value?: string | null; data?: OrderLineRow }) => {
          if (!p.value) return '—';
          return (
            <Link
              href={`/sales-orders/${p.data?.salesOrderId}`}
              className="font-semibold text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: 'orderDate',
        headerName: tViews('columns.date'),
        width: 120,
        valueFormatter: (p: { value?: string | number | Date | null }) =>
          p.value ? formatLocalDate(p.value) : '—',
      },
      {
        field: 'quantity',
        headerName: tViews('columns.quantity'),
        type: 'numericColumn',
        width: 100,
        valueFormatter: (p: { value?: string | number | null }) =>
          p.value !== null && p.value !== undefined
            ? parseFloat(String(p.value)).toLocaleString()
            : '—',
      },
      {
        field: 'pricePerUnit',
        headerName: tViews('columns.unitPrice'),
        type: 'numericColumn',
        width: 125,
        valueGetter: (p: { data?: OrderLineRow }) =>
          p.data?.pricePerUnit !== null && p.data?.pricePerUnit !== undefined
            ? parseFloat(String(p.data.pricePerUnit))
            : null,
        valueFormatter: (p: { value?: number | null; data?: OrderLineRow }) =>
          p.value === null || p.value === undefined || isNaN(p.value)
            ? '—'
            : formatAmount(p.value, p.data?.currencyCode || baseCurrency),
      },
      {
        field: 'totalAmount',
        headerName: tViews('columns.total'),
        type: 'numericColumn',
        width: 130,
        valueGetter: (p: { data?: OrderLineRow }) =>
          p.data?.totalAmount !== null && p.data?.totalAmount !== undefined
            ? parseFloat(String(p.data.totalAmount))
            : null,
        valueFormatter: (p: { value?: number | null; data?: OrderLineRow }) =>
          p.value === null || p.value === undefined || isNaN(p.value)
            ? '—'
            : formatAmount(p.value, p.data?.currencyCode || baseCurrency),
      },
      {
        field: 'stateCode',
        headerName: tViews('columns.status'),
        width: 120,
        valueFormatter: (p: { value?: string | null }) => {
          if (!p.value) return '';
          const s = String(p.value).toLowerCase();
          return tStates.has(s as Parameters<typeof tStates>[0])
            ? tStates(s as Parameters<typeof tStates>[0])
            : String(p.value);
        },
      },
    ],
    [tViews, tStates, baseCurrency],
  );

  return (
    <DetailTabGrid<OrderLineRow>
      title={tViews('ordersByPartTitle')}
      endpoint={`/api/sales-orders/lines?customerId=${encodeURIComponent(customerId)}&limit=50`}
      columns={columns}
      gridKey="customer-orders-by-part"
      urlPrefix="sales-order-lines"
      searchPlaceholder={tViews('searchOrderLines')}
      exportFileName={`orders-by-part-${customerNumber || customerId}`}
      fetchAll
      rowIdField="salesOrderLineId"
      rowHref={(row) => (row.salesOrderId ? `/sales-orders/${row.salesOrderId}` : '')}
      headerActions={headerActions}
    />
  );
}

export function CustomerInvoicesByPartGrid({
  customerId,
  customerNumber,
  headerActions,
}: {
  customerId: string;
  customerNumber?: string | null;
  headerActions?: React.ReactNode;
}) {
  const tViews = useTranslations('customers.historyViews');
  const tStates = useTranslations('common.states');
  const { baseCurrency } = useSettings();

  const columns = useMemo<ColDef<InvoiceLineRow>[]>(
    () => [
      {
        field: 'productNumber',
        headerName: tViews('columns.partNumber'),
        width: 150,
        pinned: 'left',
        cellRenderer: (p: { value?: string | null; data?: InvoiceLineRow }) => {
          if (!p.value) return '—';
          if (!p.data?.productId) {
            return <span className="font-mono">{p.value}</span>;
          }
          return (
            <Link
              href={`/products/${p.data.productId}`}
              className="font-semibold text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: 'description',
        headerName: tViews('columns.description'),
        minWidth: 200,
        flex: 1.4,
        valueFormatter: (p: { value?: string | null }) => p.value || '—',
      },
      {
        field: 'invoiceNumber',
        headerName: tViews('columns.invoiceNumber'),
        width: 150,
        cellRenderer: (p: { value?: string | null; data?: InvoiceLineRow }) => {
          if (!p.value) return '—';
          return (
            <Link
              href={`/sales-invoices/${p.data?.invoiceId}`}
              className="font-semibold text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: 'orderNumber',
        headerName: tViews('columns.orderNumber'),
        width: 140,
        cellRenderer: (p: { value?: string | null; data?: InvoiceLineRow }) => {
          if (!p.value) return '—';
          if (!p.data?.salesOrderId) {
            return <span className="font-mono">{p.value}</span>;
          }
          return (
            <Link
              href={`/sales-orders/${p.data.salesOrderId}`}
              className="text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        colId: 'invoiceDate',
        headerName: tViews('columns.date'),
        width: 120,
        valueGetter: (p: { data?: InvoiceLineRow }) =>
          p.data?.invoiceDate || p.data?.createdOn || null,
        valueFormatter: (p: { value?: string | number | Date | null }) =>
          p.value ? formatLocalDate(p.value) : '—',
      },
      {
        field: 'quantityInvoiced',
        headerName: tViews('columns.quantity'),
        type: 'numericColumn',
        width: 100,
        valueFormatter: (p: { value?: string | number | null }) =>
          p.value !== null && p.value !== undefined
            ? parseFloat(String(p.value)).toLocaleString()
            : '—',
      },
      {
        field: 'pricePerUnit',
        headerName: tViews('columns.unitPrice'),
        type: 'numericColumn',
        width: 125,
        valueGetter: (p: { data?: InvoiceLineRow }) =>
          p.data?.pricePerUnit !== null && p.data?.pricePerUnit !== undefined
            ? parseFloat(String(p.data.pricePerUnit))
            : null,
        valueFormatter: (p: { value?: number | null; data?: InvoiceLineRow }) =>
          p.value === null || p.value === undefined || isNaN(p.value)
            ? '—'
            : formatAmount(p.value, p.data?.currencyCode || baseCurrency),
      },
      {
        field: 'amount',
        headerName: tViews('columns.amount'),
        type: 'numericColumn',
        width: 130,
        valueGetter: (p: { data?: InvoiceLineRow }) =>
          p.data?.amount !== null && p.data?.amount !== undefined
            ? parseFloat(String(p.data.amount))
            : null,
        valueFormatter: (p: { value?: number | null; data?: InvoiceLineRow }) =>
          p.value === null || p.value === undefined || isNaN(p.value)
            ? '—'
            : formatAmount(p.value, p.data?.currencyCode || baseCurrency),
      },
      {
        field: 'stateCode',
        headerName: tViews('columns.status'),
        width: 120,
        valueFormatter: (p: { value?: string | null }) => {
          if (!p.value) return '';
          const s = String(p.value).toLowerCase();
          return tStates.has(s as Parameters<typeof tStates>[0])
            ? tStates(s as Parameters<typeof tStates>[0])
            : String(p.value);
        },
      },
    ],
    [tViews, tStates, baseCurrency],
  );

  return (
    <DetailTabGrid<InvoiceLineRow>
      title={tViews('invoicesByPartTitle')}
      endpoint={`/api/sales-invoices/lines?customerId=${encodeURIComponent(customerId)}&days=0&limit=50`}
      columns={columns}
      gridKey="customer-invoices-by-part"
      urlPrefix="sales-invoice-lines"
      searchPlaceholder={tViews('searchInvoiceLines')}
      exportFileName={`invoices-by-part-${customerNumber || customerId}`}
      fetchAll
      rowIdField="invoiceLineId"
      rowHref={(row) => (row.invoiceId ? `/sales-invoices/${row.invoiceId}` : '')}
      headerActions={headerActions}
    />
  );
}
