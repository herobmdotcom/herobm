'use client';

import React from 'react';
import type { ColDef } from 'ag-grid-community';
import { getCellValue } from './DataGridFormatters';

export interface DataGridPrintTableProps<T> {
  rows: T[];
  columns: ColDef<T>[];
  rowIdField?: keyof T;
  context?: unknown;
  emptyMessage: string;
}

function isNumericColumn<T>(col: ColDef<T>): boolean {
  if (col.type === 'numericColumn') return true;
  if (Array.isArray(col.type) && col.type.includes('numericColumn')) return true;
  return false;
}

/**
 * Semantic HTML table rendered exclusively for print media (@media print).
 *
 * AG Grid's virtualized viewport and absolute-positioned wrapper collapse to 0px
 * height or clip rows/columns when printed. This component renders all visible
 * columns and currently filtered/sorted rows in a clean, multi-page-friendly
 * <table> with repeating <thead> headers.
 */
export function DataGridPrintTable<T>({
  rows,
  columns,
  rowIdField,
  context,
  emptyMessage,
}: DataGridPrintTableProps<T>) {
  const printableColumns = columns.filter(
    (col) => !col.hide && !col.checkboxSelection && Boolean(col.headerName || col.field),
  );

  if (printableColumns.length === 0) {
    return null;
  }

  return (
    <div className="datagrid-print-container" data-testid="datagrid-print-table">
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-[var(--text-muted)]">{emptyMessage}</p>
      ) : (
        <table className="datagrid-print-table">
          <thead>
            <tr>
              {printableColumns.map((col, colIdx) => {
                const key = (col.colId || col.field || col.headerName || colIdx) as string;
                return (
                  <th
                    key={key}
                    className={isNumericColumn(col) ? 'numeric' : undefined}
                  >
                    {col.headerName || (col.field as string) || ''}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => {
              const rowKey =
                rowIdField && (row as Record<string, unknown>)[rowIdField as string] != null
                  ? String((row as Record<string, unknown>)[rowIdField as string])
                  : String(rowIdx);
              return (
                <tr key={rowKey}>
                  {printableColumns.map((col, colIdx) => {
                    const colKey = (col.colId || col.field || col.headerName || colIdx) as string;
                    const cellContent = getCellValue(col, row, context);
                    const isEmpty = cellContent === null || cellContent === undefined || cellContent === '';
                    return (
                      <td
                        key={colKey}
                        className={isNumericColumn(col) ? 'numeric' : undefined}
                      >
                        {isEmpty ? '—' : (cellContent as React.ReactNode)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
