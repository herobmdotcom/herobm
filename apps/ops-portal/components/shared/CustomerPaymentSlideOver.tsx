'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-hot-toast';
import * as api from '@herobm/sdk';
import {
  getErrorMessage,
  SALES_INVOICE_STATE,
  toFinancialDecimal,
  roundMoney,
} from '@herobm/shared';
import SlideOver from '@/components/shared/SlideOver';
import { Button } from '@/components/shared/Button';
import { formatAmount } from '@/lib/currency';
import { formatLocalDate } from '@/lib/date';
import { reportError } from '@/lib/api';

type PaymentMode = 'Cash' | 'Credit Card' | 'EFT' | 'Cheque';

export interface CustomerPaymentTargetInvoice {
  invoiceId: string;
  invoiceNumber: string;
  outstandingAmount: number;
  invoiceDate?: string;
}

export interface CustomerPaymentExistingReceipt {
  paymentId: string;
  paymentNumber: string;
  totalAmount: string | number;
  unallocatedAmount: string | number;
  stateCode: string;
  modeOfPayment: string;
  currencyCode: string;
}

interface OpenInvoiceRow {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  outstandingAmount: number;
  allocatedAmount: string;
  selected: boolean;
}

interface CustomerPaymentSlideOverProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  customerId: string;
  customerName: string;
  currencyCode: string;
  initialInvoice?: CustomerPaymentTargetInvoice;
  existingPayment?: CustomerPaymentExistingReceipt | null;
}

export default function CustomerPaymentSlideOver({
  open,
  onClose,
  onSuccess,
  customerId,
  customerName,
  currencyCode,
  initialInvoice,
  existingPayment,
}: CustomerPaymentSlideOverProps) {
  const t = useTranslations('payments');
  const tCommon = useTranslations('common');

  const isAllocateMode = Boolean(existingPayment);
  const effectiveCurrency = existingPayment?.currencyCode || currencyCode || 'AUD';

  const [modeOfPayment, setModeOfPayment] = useState<PaymentMode>('Cash');
  const [paymentDate, setPaymentDate] = useState<string>(
    () => new Date().toISOString().split('T')[0],
  );
  const [totalAmount, setTotalAmount] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [openInvoices, setOpenInvoices] = useState<OpenInvoiceRow[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadOpenInvoices = useCallback(async () => {
    if (!customerId) return;
    if (initialInvoice && !existingPayment) {
      setOpenInvoices([
        {
          invoiceId: initialInvoice.invoiceId,
          invoiceNumber: initialInvoice.invoiceNumber,
          invoiceDate: initialInvoice.invoiceDate || '',
          outstandingAmount: initialInvoice.outstandingAmount,
          allocatedAmount: roundMoney(
            toFinancialDecimal(initialInvoice.outstandingAmount),
          ).toFixed(2),
          selected: true,
        },
      ]);
      return;
    }

    setLoadingInvoices(true);
    try {
      const res = await api.invoiceDetailControllerGetSalesInvoicesGlobal({
        customerId,
        days: '0',
        limit: 100,
      });
      const rawData = res.data as unknown as
        | { data?: Array<Record<string, unknown>> }
        | Array<Record<string, unknown>>;
      const list = Array.isArray(rawData)
        ? rawData
        : Array.isArray(rawData?.data)
        ? rawData.data
        : [];

      const rows: OpenInvoiceRow[] = list
        .filter((inv) => {
          const state = String(inv.stateCode || '');
          const outstanding = toFinancialDecimal(
            (inv.outstandingAmount as string | number) || 0,
          );
          return (
            state !== SALES_INVOICE_STATE.CANCELLED &&
            state !== SALES_INVOICE_STATE.PAID &&
            outstanding.greaterThan(0)
          );
        })
        .map((inv) => ({
          invoiceId: String(inv.invoiceId || ''),
          invoiceNumber: String(inv.invoiceNumber || ''),
          invoiceDate: String(inv.invoiceDate || inv.createdOn || ''),
          outstandingAmount: roundMoney(
            toFinancialDecimal((inv.outstandingAmount as string | number) || 0),
          ).toNumber(),
          allocatedAmount: '',
          selected: false,
        }));

      setOpenInvoices(rows);
    } catch (err: unknown) {
      reportError(err, 'CustomerPaymentSlideOver:loadOpenInvoices');
      toast.error(getErrorMessage(err));
      setOpenInvoices([]);
    } finally {
      setLoadingInvoices(false);
    }
  }, [customerId, initialInvoice, existingPayment, effectiveCurrency]);

  useEffect(() => {
    if (!open) return;
    setModeOfPayment('Cash');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setReferenceNumber('');
    if (initialInvoice && !existingPayment) {
      setTotalAmount(
        roundMoney(
          toFinancialDecimal(initialInvoice.outstandingAmount),
        ).toFixed(2),
      );
    } else {
      setTotalAmount('');
    }
    loadOpenInvoices();
  }, [open, initialInvoice, existingPayment, effectiveCurrency, loadOpenInvoices]);

  const maxAvailable = useMemo(() => {
    if (isAllocateMode && existingPayment) {
      return toFinancialDecimal(existingPayment.unallocatedAmount || 0);
    }
    return toFinancialDecimal(totalAmount || 0);
  }, [isAllocateMode, existingPayment, totalAmount]);

  const totalAllocated = useMemo(() => {
    return openInvoices.reduce((acc, row) => {
      if (!row.selected) return acc;
      return acc.plus(toFinancialDecimal(row.allocatedAmount || 0));
    }, toFinancialDecimal(0));
  }, [openInvoices]);

  const remainingToAllocate = useMemo(() => {
    return maxAvailable.minus(totalAllocated);
  }, [maxAvailable, totalAllocated]);

  const handleToggleInvoice = (invoiceId: string) => {
    setOpenInvoices((prev) =>
      prev.map((row) => {
        if (row.invoiceId !== invoiceId) return row;
        if (row.selected) {
          return { ...row, selected: false, allocatedAmount: '' };
        }
        const currentAllocatedOthers = prev.reduce((acc, other) => {
          if (!other.selected || other.invoiceId === invoiceId) return acc;
          return acc.plus(toFinancialDecimal(other.allocatedAmount || 0));
        }, toFinancialDecimal(0));

        const available = maxAvailable.greaterThan(0)
          ? maxAvailable.minus(currentAllocatedOthers)
          : toFinancialDecimal(row.outstandingAmount);
        const outstandingDec = toFinancialDecimal(row.outstandingAmount);
        const toApply = available.greaterThan(0)
          ? available.lessThan(outstandingDec)
            ? available
            : outstandingDec
          : outstandingDec;

        return {
          ...row,
          selected: true,
          allocatedAmount: roundMoney(toApply).toFixed(2),
        };
      }),
    );
  };

  const handleAllocationAmountChange = (invoiceId: string, val: string) => {
    setOpenInvoices((prev) =>
      prev.map((row) => {
        if (row.invoiceId !== invoiceId) return row;
        const parsed = toFinancialDecimal(val || 0);
        return {
          ...row,
          allocatedAmount: val,
          selected: parsed.greaterThan(0),
        };
      }),
    );
  };

  const handleSubmit = async () => {
    const selectedAllocations = openInvoices
      .filter(
        (row) =>
          row.selected &&
          toFinancialDecimal(row.allocatedAmount || 0).greaterThan(0),
      )
      .map((row) => ({
        referenceType: 'sales_invoice' as const,
        referenceId: row.invoiceId,
        allocatedAmount: roundMoney(
          toFinancialDecimal(row.allocatedAmount),
        ).toNumber(),
      }));

    if (isAllocateMode && existingPayment) {
      if (selectedAllocations.length === 0) {
        toast.error(t('manager.messages.noOutstandingInvoices'));
        return;
      }
      if (totalAllocated.greaterThan(maxAvailable.plus(0.001))) {
        toast.error(t('manager.messages.allocationExceedsUnallocated'));
        return;
      }

      setSubmitting(true);
      try {
        await api.paymentsControllerAllocateCustomerReceipt(
          existingPayment.paymentId,
          { allocations: selectedAllocations } as unknown as api.AllocateCustomerReceiptDto,
        );
        toast.success(t('applyReceipt.allocatedSuccess'));
        onSuccess();
        onClose();
      } catch (err: unknown) {
        reportError(err, 'CustomerPaymentSlideOver:allocate');
        toast.error(getErrorMessage(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const enteredTotal = toFinancialDecimal(totalAmount || 0);
    const effectiveTotal = enteredTotal.greaterThan(0)
      ? enteredTotal
      : totalAllocated;

    if (!effectiveTotal.greaterThan(0)) {
      toast.error(t('manager.messages.failedToCreate'));
      return;
    }

    if (totalAllocated.greaterThan(effectiveTotal.plus(0.001))) {
      toast.error(t('manager.messages.allocationExceedsUnallocated'));
      return;
    }

    setSubmitting(true);
    try {
      await api.paymentsControllerCreateCustomerReceipt({
        paymentId: crypto.randomUUID(),
        partyId: customerId,
        paymentDate: new Date(paymentDate).toISOString(),
        modeOfPayment,
        totalAmount: roundMoney(effectiveTotal).toNumber(),
        currencyCode: effectiveCurrency,
        referenceNumber: referenceNumber.trim() || undefined,
        submitImmediately: modeOfPayment !== 'Cheque',
        allocations:
          selectedAllocations.length > 0 ? selectedAllocations : undefined,
      } as unknown as api.CreateCustomerReceiptDto);

      toast.success(
        modeOfPayment === 'Cheque'
          ? t('applyReceipt.chequeRecordedSuccess')
          : t('applyReceipt.paymentRecordedSuccess'),
      );
      onSuccess();
      onClose();
    } catch (err: unknown) {
      reportError(err, 'CustomerPaymentSlideOver:create');
      toast.error(getErrorMessage(err) || t('manager.messages.failedToCreate'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SlideOver
      isOpen={open}
      onClose={onClose}
      title={
        isAllocateMode
          ? `${t('applyReceipt.allocateTitle')} — ${existingPayment?.paymentNumber || ''}`
          : `${t('applyReceipt.recordTitle')} — ${customerName}`
      }
      width="max-w-2xl"
    >
      <div className="flex flex-col gap-4 p-1">
        {isAllocateMode && existingPayment ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm">
            <div>
              <div className="text-xs text-[var(--text-muted)]">{t('mode')}</div>
              <div className="font-semibold">{existingPayment.modeOfPayment}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">{t('status')}</div>
              <div className="font-semibold capitalize">{existingPayment.stateCode}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                {t('manager.labels.totalAmount')}
              </div>
              <div className="font-semibold tabular-nums">
                {formatAmount(Number(existingPayment.totalAmount), effectiveCurrency)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                {t('manager.labels.unallocatedAmount')}
              </div>
              <div className="font-semibold text-[var(--accent)] tabular-nums">
                {formatAmount(
                  Number(existingPayment.unallocatedAmount),
                  effectiveCurrency,
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1 text-[var(--text-muted)]">
                  {t('manager.labels.mode')}
                </label>
                <select
                  className="input w-full"
                  value={modeOfPayment}
                  onChange={(e) => setModeOfPayment(e.target.value as PaymentMode)}
                >
                  <option value="Cash">{t('manager.options.cash')}</option>
                  <option value="Credit Card">{t('manager.options.creditCard')}</option>
                  <option value="EFT">{t('manager.options.eft')}</option>
                  <option value="Cheque">{t('manager.options.cheque')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1 text-[var(--text-muted)]">
                  {t('manager.labels.date')}
                </label>
                <input
                  type="date"
                  className="input w-full"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>
            </div>

            {modeOfPayment === 'Cheque' && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                {t('applyReceipt.chequeDraftNotice')}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1 text-[var(--text-muted)]">
                  {t('manager.labels.totalAmount')} ({effectiveCurrency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input w-full"
                  placeholder={t('manager.placeholders.amount')}
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1 text-[var(--text-muted)]">
                  {t('manager.labels.reference')}
                </label>
                <input
                  type="text"
                  className="input w-full"
                  placeholder={t('manager.placeholders.reference')}
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Open Invoices Allocation Section */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('applyReceipt.applyToInvoices')}
            </h4>
            {maxAvailable.greaterThan(0) && (
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {t('manager.labels.remainingToAllocate')}:{' '}
                <strong
                  className={
                    remainingToAllocate.lessThan(0)
                      ? 'text-red-500'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {formatAmount(remainingToAllocate.toNumber(), effectiveCurrency)}
                </strong>
              </span>
            )}
          </div>

          {loadingInvoices ? (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              {t('manager.messages.loadingInvoices')}
            </div>
          ) : openInvoices.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center border border-dashed border-[var(--border)] rounded-lg">
              {t('applyReceipt.noOpenInvoices')}
            </div>
          ) : (
            <div className="border border-[var(--border)] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-surface)] text-xs text-[var(--text-muted)]">
                  <tr>
                    <th className="p-2 text-left w-10"></th>
                    <th className="p-2 text-left">{t('manager.columns.invoiceNo')}</th>
                    <th className="p-2 text-left">{t('manager.columns.date')}</th>
                    <th className="p-2 text-right">{t('manager.columns.outstanding')}</th>
                    <th className="p-2 text-right w-36">{t('manager.columns.allocated')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {openInvoices.map((row) => (
                    <tr key={row.invoiceId} className="hover:bg-[var(--bg-surface)]/50">
                      <td className="p-2">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={() => handleToggleInvoice(row.invoiceId)}
                        />
                      </td>
                      <td className="p-2 font-medium">{row.invoiceNumber}</td>
                      <td className="p-2 text-[var(--text-muted)]">
                        {row.invoiceDate ? formatLocalDate(row.invoiceDate) : '—'}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {formatAmount(row.outstandingAmount, effectiveCurrency)}
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={row.outstandingAmount}
                          className="input input-sm w-full text-right tabular-nums"
                          placeholder={t('manager.placeholders.amount')}
                          value={row.allocatedAmount}
                          onChange={(e) =>
                            handleAllocationAmountChange(row.invoiceId, e.target.value)
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            {tCommon('cancel')}
          </Button>
          <Button variant="primary" onClick={handleSubmit} disabled={submitting}>
            {submitting
              ? t('saving')
              : isAllocateMode
              ? t('applyReceipt.saveAllocationButton')
              : t('applyReceipt.recordButton')}
          </Button>
        </div>
      </div>
    </SlideOver>
  );
}
