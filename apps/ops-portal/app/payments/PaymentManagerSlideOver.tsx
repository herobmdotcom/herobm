'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import SlideOver from '@/components/shared/SlideOver';
import { Button } from '@/components/shared/Button';
import { useTranslations } from 'next-intl';
import { reportError } from '@/lib/api';
import * as api from '@herobm/sdk';
import { toast } from 'react-hot-toast';
import Link from 'next/link';
import { routes } from '@/lib/routes';
import { useSettings } from '@/components/SettingsProvider';
import { formatAmount } from '@/lib/currency';
import { formatLocalDate } from '@/lib/date';
import StateBadge from '@/components/StateBadge';
import { ValidState } from '@/types/states';
import {
  PAYMENT_TYPE,
  PAYMENT_STATE, 
  SALES_INVOICE_STATE, 
  PURCHASE_INVOICE_STATE,
  SALES_CREDIT_NOTE_STATE,
  PURCHASE_DEBIT_NOTE_STATE,
  calculateEarlyPaymentDiscount,
  DATA_SOURCE_CONTEXT,
  getErrorMessage,
  toFinancialDecimal,
  roundMoney,
} from '@herobm/shared';

import SupplierSelect from '@/components/shared/SupplierSelect';
import DataGrid from '@/components/DataGrid';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import PartialAllocationModal from './PartialAllocationModal';
import EmailDocumentDialog from '@/components/shared/EmailDocumentDialog';

import { Switch } from '@/components/shared/Switch';

const ToggleCell = (p: ICellRendererParams<OutstandingInvoice>) => {
  const data = p.data;
  const context = p.context as { handleToggle: (inv: OutstandingInvoice) => void, t: (key: string) => string };
  
  if (!data || !context) return null;
  const { handleToggle, t } = context;

  const isAllocated = data.pendingAllocation > 0;

  return (
    <div className="flex items-center h-full">
      <Switch
        checked={isAllocated}
        onCheckedChange={() => handleToggle(data)}
        title={isAllocated ? t("manager.messages.clickToRemoveAllocation") : t("manager.messages.clickToAutoAllocateMax")}
      />
    </div>
  );
};
import CustomerSelect from '@/components/shared/CustomerSelect';
import GLAccountSelect from '@/components/shared/GLAccountSelect';

interface Props {
  paymentId: string | null;
  onClose: () => void;
  onSaved: (close?: boolean, createdPaymentId?: string) => void;
  onNext?: () => void;
  onPrev?: () => void;
}

function resolveDefaultBankForMode(
  paymentType: string,
  mode: string,
  gl: {
    defaultBankAccountId?: string | null;
    defaultOtcCashAccountId?: string | null;
    defaultOtcCardAccountId?: string | null;
  } | null | undefined,
): string {
  if (!gl) return '';
  const isOutboundPayment =
    paymentType === PAYMENT_TYPE.SUPPLIER_PAYMENT ||
    paymentType === PAYMENT_TYPE.DIRECT_PAYMENT;

  // Outbound payments should not default to inbound POS/OTC clearing accounts
  if (isOutboundPayment) {
    return mode === 'Credit Card' ? '' : (gl.defaultBankAccountId || '');
  }

  if (mode === 'Cash') {
    return gl.defaultOtcCashAccountId || gl.defaultBankAccountId || '';
  }
  if (mode === 'Credit Card') {
    return gl.defaultOtcCardAccountId || gl.defaultBankAccountId || '';
  }
  return gl.defaultBankAccountId || '';
}

interface Allocation {
  allocationId: string;
  referenceType: 'sales_invoice' | 'purchase_invoice';
  referenceId: string;
  invoiceNumber?: string;
  allocatedAmount: string;
}

interface PaymentLine { accountId: string; amount: string; memo: string; accountName: string }

interface PaymentData {
  paymentId: string;
  paymentNumber: string;
  paymentType: string;
  partyId: string;
  partyName?: string;
  paymentDate: string;
  modeOfPayment: string;
  totalAmount: string;
  unallocatedAmount: string;
  stateCode: string;
  currencyCode: string;
  glAccountBank: string;
  referenceNumber?: string;
  allocations: Allocation[];
  lines?: PaymentLine[];
}

interface OutstandingInvoice {
  id: string;
  invoiceNumber: string;
  totalAmount: string;
  outstandingAmount: string;
  date: string;
  referenceType: 'sales_invoice' | 'purchase_invoice' | 'sales_credit_note' | 'purchase_debit_note';
  earlyPaymentDiscount?: string | null;
  earlyPaymentDiscountDays?: number | null;
  // Local state for allocation editing
  pendingAllocation: number;
  pendingDiscountAmount: number;
}

export default function PaymentManagerSlideOver({ paymentId, onClose, onSaved, onNext, onPrev }: Props) {
  const t = useTranslations('payments');
  const tCommon = useTranslations('common');
  const { baseCurrency, gl } = useSettings();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadingJournal, setLoadingJournal] = useState(false);
  const [journalEntry, setJournalEntry] = useState<Record<string, unknown> | null>(null);
  const [data, setData] = useState<PaymentData | null>(null);
  const [partialModalOpen, setPartialModalOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<OutstandingInvoice | null>(null);
  const [bankManuallySelected, setBankManuallySelected] = useState(false);

  
  // Creation Form State
  const [form, setForm] = useState({
    paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT as string,
    partyId: '',
    paymentDate: new Date().toISOString().split('T')[0],
    modeOfPayment: 'EFT',
    totalAmount: '',
    glAccountBank: resolveDefaultBankForMode(PAYMENT_TYPE.CUSTOMER_RECEIPT, 'EFT', gl),
    currencyCode: baseCurrency,
    referenceNumber: '',
    lines: [] as { id: string; accountId: string; amount: string; memo: string }[],
  });

  // Allocation State
  const [outstandingInvoices, setOutstandingInvoices] = useState<OutstandingInvoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  // Document Dialog State & PDF Generator
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [emailDialogMode, setEmailDialogMode] = useState<'email' | 'print'>('email');

  const isSupplierPayment = data?.paymentType === PAYMENT_TYPE.SUPPLIER_PAYMENT;
  const isCustomerReceipt = data?.paymentType === PAYMENT_TYPE.CUSTOMER_RECEIPT;

  const handleGeneratePaymentDocumentPdf = async (customPdfText?: string) => {
    if (!paymentId || !data) return;
    try {
      const response = isSupplierPayment
        ? await api.pdfTemplatesControllerRunHook(
            'supplier-remittance-advice',
            { customPdfText },
            {
              id: paymentId,
              context: DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE,
            },
          )
        : await api.pdfTemplatesControllerRunHook(
            'customer-payment-receipt',
            { customPdfText },
            {
              id: paymentId,
              context: DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
            },
          );
      const blob = response.data;
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      reportError(err, 'PaymentManagerSlideOver.generatePaymentDocumentPdf');
      toast.error(
        isSupplierPayment
          ? 'Failed to generate Remittance Advice PDF'
          : 'Failed to generate Payment Receipt PDF',
      );
    }
  };

  const loadPayment = useCallback(async () => {
    if (!paymentId) return;
    setLoading(true);
    try {
      const res = (await api.paymentsControllerFindOne(paymentId)).data as unknown as PaymentData;
      setData(res);

      if (res.stateCode === PAYMENT_STATE.SUBMITTED) {
        setLoadingJournal(true);
        api.glControllerGetJournalEntryBySource('payment_entry', paymentId)
          .then(jrnl => setJournalEntry((jrnl as unknown as { data: Record<string, unknown> }).data))
          .catch(err => reportError(err, 'PaymentManagerSlideOver.loadLedgerImpact'))
          .finally(() => setLoadingJournal(false));
      } else {
        setJournalEntry(null);
      }
    } catch (err) {
      toast.error('Failed to load payment details: ' + getErrorMessage(err));
      reportError(err, 'PaymentManagerSlideOver.loadPayment');
    } finally {
      setLoading(false);
    }
  }, [paymentId]);

  const defaultBankAccountId = gl?.defaultBankAccountId ?? null;
  const defaultOtcCashAccountId = gl?.defaultOtcCashAccountId ?? null;
  const defaultOtcCardAccountId = gl?.defaultOtcCardAccountId ?? null;

  useEffect(() => {
    if (paymentId) {
      loadPayment();
    } else {
      setData(null);
      setJournalEntry(null);
      setBankManuallySelected(false);

      setForm({
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        partyId: '',
        paymentDate: new Date().toISOString().split('T')[0],
        modeOfPayment: 'EFT',
        totalAmount: '',
        glAccountBank: resolveDefaultBankForMode(PAYMENT_TYPE.CUSTOMER_RECEIPT, 'EFT', {
          defaultBankAccountId,
          defaultOtcCashAccountId,
          defaultOtcCardAccountId,
        }),
        currencyCode: baseCurrency,
        referenceNumber: '',
        lines: [],
      });
    }
  }, [
    paymentId,
    baseCurrency,
    defaultBankAccountId,
    defaultOtcCashAccountId,
    defaultOtcCardAccountId,
    loadPayment,
  ]);

  // Load outstanding invoices for allocation
  const loadOutstandingInvoices = useCallback(async () => {
    if (!data || (data.stateCode !== PAYMENT_STATE.DRAFT && data.stateCode !== PAYMENT_STATE.SUBMITTED)) return;

    if (parseFloat(data.unallocatedAmount) <= 0) {
      setOutstandingInvoices([]);
      return;
    }

    if (data.paymentType.startsWith('direct_')) {
      setOutstandingInvoices([]);
      return;
    }
    
    setLoadingInvoices(true);
    try {
      let referenceType: 'sales_invoice' | 'purchase_invoice' | 'sales_credit_note' | 'purchase_debit_note' = 'sales_invoice';
      
      type InvoiceLike = {
        invoiceId?: string;
        creditNoteId?: string;
        debitNoteId?: string;
        invoiceNumber?: string;
        creditNoteNumber?: string;
        debitNoteNumber?: string;
        totalAmount: string | number;
        outstandingAmount: string | number;
        invoiceDate?: string;
        createdOn?: string;
        stateCode: string;
        earlyPaymentDiscount?: string | null;
        earlyPaymentDiscountDays?: number | null;
      };

      let list: InvoiceLike[] = [];

      const extractList = (res: unknown): InvoiceLike[] => {
        const payload = (res as { data?: unknown })?.data ?? res;
        return (Array.isArray(payload) ? payload : (Array.isArray((payload as { data?: unknown })?.data) ? (payload as { data?: unknown }).data : [])) as InvoiceLike[];
      };

      if (data.paymentType === PAYMENT_TYPE.CUSTOMER_RECEIPT) {
        const res = await api.invoiceDetailControllerGetSalesInvoicesGlobal({ customerId: data.partyId, balanceStatus: 'unpaid', days: '0', limit: 2000 });
        list = extractList(res);
        referenceType = 'sales_invoice';
      } else if (data.paymentType === PAYMENT_TYPE.CUSTOMER_REFUND) {
        const res = await api.salesCreditNotesControllerFindAll({ customerId: data.partyId, balanceStatus: 'unpaid', limit: 2000 });
        list = extractList(res);
        referenceType = 'sales_credit_note';
      } else if (data.paymentType === PAYMENT_TYPE.SUPPLIER_PAYMENT) {
        const res = await api.invoiceDetailControllerGetPurchaseInvoicesGlobal({ supplierId: data.partyId, balanceStatus: 'unpaid', days: '0', limit: 2000 });
        list = extractList(res);
        referenceType = 'purchase_invoice';
      } else if (data.paymentType === PAYMENT_TYPE.SUPPLIER_REFUND) {
        const res = await api.purchaseDebitNotesControllerFindAll({ supplierId: data.partyId, balanceStatus: 'unpaid', limit: 2000 });
        list = extractList(res);
        referenceType = 'purchase_debit_note';
      }
      
      const invoices = list
        .filter((inv) => {
          if (
            inv.stateCode === SALES_INVOICE_STATE.PAID ||
            inv.stateCode === PURCHASE_INVOICE_STATE.PAID ||
            inv.stateCode === SALES_CREDIT_NOTE_STATE.DRAFT ||
            inv.stateCode === SALES_CREDIT_NOTE_STATE.CANCELLED ||
            inv.stateCode === PURCHASE_DEBIT_NOTE_STATE.DRAFT ||
            inv.stateCode === PURCHASE_DEBIT_NOTE_STATE.CANCELLED
          ) {
            return false;
          }
          return parseFloat(String(inv.outstandingAmount)) > 0;
        })
        .map((inv) => ({
          id: inv.invoiceId || inv.creditNoteId || inv.debitNoteId || '',
          invoiceNumber: inv.invoiceNumber || inv.creditNoteNumber || inv.debitNoteNumber || '',
          totalAmount: String(inv.totalAmount),
          outstandingAmount: String(inv.outstandingAmount),
          date: inv.invoiceDate || inv.createdOn || '',
          stateCode: inv.stateCode,
          referenceType,
          pendingAllocation: 0,
          pendingDiscountAmount: 0,
          earlyPaymentDiscount: inv.earlyPaymentDiscount,
          earlyPaymentDiscountDays: inv.earlyPaymentDiscountDays,
        }));
      
      setOutstandingInvoices(invoices);
    } catch (err) {
      toast.error('Failed to load outstanding invoices: ' + getErrorMessage(err));
      reportError(err, 'PaymentManagerSlideOver.loadInvoices');
    } finally {
      setLoadingInvoices(false);
    }
  }, [data]);

  useEffect(() => {
    if (data?.stateCode === PAYMENT_STATE.DRAFT || data?.stateCode === PAYMENT_STATE.SUBMITTED) {
      loadOutstandingInvoices();
    }
  }, [data?.stateCode, data?.unallocatedAmount, loadOutstandingInvoices]);

  const handleToggle = useCallback((invoice: OutstandingInvoice) => {
    if (!data) return;
    setOutstandingInvoices(prev => prev.map(p => {
      if (p.id !== invoice.id) return p;

      if (p.pendingAllocation > 0 || p.pendingDiscountAmount > 0) {
        // Toggle OFF
        return { ...p, pendingAllocation: 0, pendingDiscountAmount: 0 };
      } else {
        // Toggle ON: calculate what we can allocate
        let discountVal = 0;
        
        if (p.earlyPaymentDiscount != null && p.earlyPaymentDiscountDays != null && data.paymentDate) {
          const result = calculateEarlyPaymentDiscount({
            invoiceDate: p.date ? new Date(p.date) : new Date(),
            outstandingAmount: p.outstandingAmount,
            earlyPaymentDiscount: p.earlyPaymentDiscount,
            earlyPaymentDiscountDays: p.earlyPaymentDiscountDays,
            currentDate: new Date(data.paymentDate)
          });
          if (result.isEligible) {
            discountVal = result.discountAmount;
          }
        }

        const currentAllocated = prev.reduce((sum, item) => sum + (item.id === invoice.id ? 0 : item.pendingAllocation), 0);
        const maxAvailable = parseFloat(data.unallocatedAmount) - currentAllocated;
        
        const remainingToClear = Math.max(0, parseFloat(p.outstandingAmount) - discountVal);
        const toAllocate = Math.min(remainingToClear, Math.max(0, maxAvailable));
        
        // Only apply discount if we are fully allocating the remaining balance
        const actualDiscount = (toAllocate >= remainingToClear && toAllocate > 0) ? discountVal : 0;
        
        return { ...p, pendingAllocation: toAllocate, pendingDiscountAmount: actualDiscount };
      }
    }));
  }, [data]);

  const allocationColumns = useMemo<ColDef[]>(() => [
    {
      headerName: t('manager.columns.allocate'),
      cellRenderer: ToggleCell,
      width: 100,
      suppressSizeToFit: true,
      sortable: false,
      filter: false,
      pinned: 'left',
      lockPinned: true,
      lockPosition: 'left',
    },
    { 
      field: 'date', 
      headerName: t('manager.columns.date'), 
      width: 140,
      valueFormatter: (p) => formatLocalDate(p.value, undefined, '')
    },
    { field: 'invoiceNumber', headerName: t('manager.columns.invoiceNo'), flex: 1 },
    { 
      field: 'stateCode', 
      headerName: 'State', 
      width: 140,
      valueFormatter: (p) => p.value ? p.value.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()) : ''
    },
    { 
      field: 'outstandingAmount', 
      headerName: t('manager.columns.outstanding'), 
      width: 150,
      type: 'numericColumn',
      valueFormatter: (p) => data ? formatAmount(parseFloat(p.value), data.currencyCode) : ''
    },
    { 
      field: 'pendingAllocation', 
      headerName: t('manager.columns.allocated'), 
      width: 150,
      type: 'numericColumn',
      valueFormatter: (p) => p.value > 0 && data ? formatAmount(p.value, data.currencyCode) : ''
    },
    { 
      field: 'pendingDiscountAmount', 
      headerName: t('manager.columns.discount'), 
      width: 150,
      type: 'numericColumn',
      valueFormatter: (p) => p.value > 0 && data ? formatAmount(p.value, data.currencyCode) : ''
    }
  ], [data, t]);

  const totalAllocatedNow = outstandingInvoices.reduce((sum, i) => sum + i.pendingAllocation, 0);
  const remainingToAllocate = data ? parseFloat(data.unallocatedAmount) - totalAllocatedNow : 0;

  const handleCreate = async () => {
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        paymentId: crypto.randomUUID(),
        partyId: form.partyId || undefined,
        totalAmount: parseFloat(form.totalAmount),
        lines: form.lines && form.lines.length > 0 && form.paymentType.startsWith('direct_') ? form.lines.map(l => ({
          accountId: l.accountId,
          amount: parseFloat(l.amount) || 0,
          memo: l.memo
        })) : undefined,
        submitImmediately: false,
      };
      const res = await api.paymentsControllerCreate(payload as unknown as Parameters<typeof api.paymentsControllerCreate>[0]);
      const createdId = (res?.data as { paymentId?: string } | undefined)?.paymentId || payload.paymentId;
      toast.success(t('manager.messages.paymentCreated'));
      if (form.paymentType.startsWith('direct_')) {
        onSaved();
      } else {
        onSaved(false, createdId);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err) || t('manager.messages.failedToCreate'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLine = () => {
    setForm({
      ...form,
      lines: [...form.lines, { id: Math.random().toString(), accountId: '', amount: '', memo: '' }]
    });
  };

  const handleRemoveLine = (id: string) => {
    setForm({
      ...form,
      lines: form.lines.filter(l => l.id !== id)
    });
  };

  const handleLineChange = (id: string, field: string, value: string) => {
    setForm(prev => {
      const newLines = prev.lines.map(l => l.id === id ? { ...l, [field]: value } : l);
      
      // Auto-compute total if we're changing amounts
      let newTotal = prev.totalAmount;
      if (field === 'amount') {
        const sum = newLines.reduce((acc, l) => acc + (parseFloat(l.amount) || 0), 0);
        newTotal = sum > 0 ? sum.toFixed(2) : prev.totalAmount;
      }
      
      return {
        ...prev,
        lines: newLines,
        totalAmount: newTotal
      };
    });
  };

  const handleSubmitPayment = async () => {
    if (!paymentId) return;
    setSubmitting(true);
    try {
      await api.paymentsControllerSubmit(paymentId);
      toast.success(t('manager.messages.paymentSubmitted'));
      loadPayment();
      onSaved(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPayment = async () => {
    if (!paymentId) return;
    
    const isDraft = data?.stateCode === PAYMENT_STATE.DRAFT;
    const message = isDraft 
      ? t('manager.messages.deleteDraftConfirm') 
      : t('manager.messages.reversePaymentConfirm');
    
    if (!confirm(message)) return;
    
    setSubmitting(true);
    try {
      if (isDraft) {
        await api.paymentsControllerRemove(paymentId);
      } else {
        await api.paymentsControllerCancel(paymentId);
      }
      toast.success(isDraft ? t('manager.messages.paymentDeleted') : t('manager.messages.paymentCancelled'));
      loadPayment();
      onSaved(); // Refresh grid
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualAllocateChange = (id: string, value: string) => {
    const amount = parseFloat(value) || 0;
    setOutstandingInvoices(prev => prev.map(inv => 
      inv.id === id ? { ...inv, pendingAllocation: amount } : inv
    ));
  };

  const handleAutoAllocateOldestFirst = useCallback(() => {
    if (!data || outstandingInvoices.length === 0) return;

    const sortedIds = [...outstandingInvoices]
      .sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.date ? new Date(b.date).getTime() : Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) return timeA - timeB;
        return a.invoiceNumber.localeCompare(b.invoiceNumber);
      })
      .map(inv => inv.id);

    let remainingDec = toFinancialDecimal(data.unallocatedAmount);
    const allocationMap = new Map<string, { allocation: number; discount: number }>();

    for (const id of sortedIds) {
      if (remainingDec.lte(0)) {
        allocationMap.set(id, { allocation: 0, discount: 0 });
        continue;
      }

      const inv = outstandingInvoices.find(item => item.id === id);
      if (!inv) continue;

      let discountDec = toFinancialDecimal(0);
      if (inv.earlyPaymentDiscount != null && inv.earlyPaymentDiscountDays != null && data.paymentDate) {
        const result = calculateEarlyPaymentDiscount({
          invoiceDate: inv.date ? new Date(inv.date) : new Date(),
          outstandingAmount: inv.outstandingAmount,
          earlyPaymentDiscount: inv.earlyPaymentDiscount,
          earlyPaymentDiscountDays: inv.earlyPaymentDiscountDays,
          currentDate: new Date(data.paymentDate),
        });
        if (result.isEligible) {
          discountDec = toFinancialDecimal(result.discountAmount);
        }
      }

      const outstandingDec = toFinancialDecimal(inv.outstandingAmount);
      const remainingToClearDec = outstandingDec.minus(discountDec).greaterThan(0)
        ? outstandingDec.minus(discountDec)
        : toFinancialDecimal(0);

      const toAllocateDec = remainingToClearDec.lte(remainingDec) ? remainingToClearDec : remainingDec;
      const roundedAlloc = roundMoney(toAllocateDec);
      const actualDiscount = toAllocateDec.gte(remainingToClearDec) && roundedAlloc.gt(0)
        ? roundMoney(discountDec)
        : toFinancialDecimal(0);

      remainingDec = roundMoney(remainingDec.minus(roundedAlloc));
      allocationMap.set(id, {
        allocation: roundedAlloc.toNumber(),
        discount: actualDiscount.toNumber(),
      });
    }

    setOutstandingInvoices(prev =>
      prev.map(inv => {
        const next = allocationMap.get(inv.id);
        return next
          ? { ...inv, pendingAllocation: next.allocation, pendingDiscountAmount: next.discount }
          : inv;
      }),
    );
  }, [data, outstandingInvoices]);

  const submitAllocations = async (submitAfter = false) => {
    if (!paymentId) return;
    const allocations = outstandingInvoices
      .filter(inv => inv.pendingAllocation > 0 || inv.pendingDiscountAmount > 0)
      .map(inv => ({
        referenceType: inv.referenceType,
        referenceId: inv.id,
        allocatedAmount: inv.pendingAllocation,
        discountAmount: inv.pendingDiscountAmount || 0,
      }));

    if (allocations.length === 0) return;

    // Check total allocation doesn't exceed unallocated
    const totalAllocated = allocations.reduce((sum, a) => sum + a.allocatedAmount, 0);
    if (totalAllocated > parseFloat(data?.unallocatedAmount || '0')) {
      toast.error(t('manager.messages.allocationExceedsUnallocated'));
      return;
    }

    setSubmitting(true);
    try {
      await api.paymentsControllerAllocate(paymentId, { allocations: allocations as unknown as Parameters<typeof api.paymentsControllerAllocate>[1]['allocations'] });
      if (submitAfter && data?.stateCode === PAYMENT_STATE.DRAFT) {
        await api.paymentsControllerSubmit(paymentId);
        toast.success(t('manager.messages.paymentSubmitted'));
      } else {
        toast.success(t('manager.messages.allocationsSaved'));
      }
      loadPayment();
      onSaved(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };



  const isDraft = data?.stateCode === PAYMENT_STATE.DRAFT;
  const isSubmitted = data?.stateCode === PAYMENT_STATE.SUBMITTED;

  const actionsContent = (
    <div className="flex items-center gap-2">
      {/* Lifecycle Actions */}
      {isDraft && (
        <div className="flex items-center gap-2">

          <Button variant="secondary" size="sm"
            onClick={handleCancelPayment}
            disabled={submitting}
          >
            {tCommon('cancel')}
          </Button>
          <Button variant="primary" 
            onClick={handleSubmitPayment}
            disabled={submitting}
            className="btn btn-primary btn-sm"
          >
            {tCommon('submit')}
          </Button>
        </div>
      )}

      {isSubmitted && (
        <div className="flex items-center gap-2">
          {(!data?.allocations || data.allocations.length === 0) && (
            <Button variant="secondary" size="sm"
              onClick={handleCancelPayment}
              disabled={submitting}
            >
              {t('manager.buttons.reverse')}
            </Button>
          )}

        </div>
      )}

      {/* Supplier Remittance Actions */}
      {data?.paymentType === PAYMENT_TYPE.SUPPLIER_PAYMENT && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmailDialogMode('print');
              setIsEmailDialogOpen(true);
            }}
            disabled={submitting}
          >
            Print Remittance
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmailDialogMode('email');
              setIsEmailDialogOpen(true);
            }}
            disabled={submitting}
          >
            Email Remittance
          </Button>
        </div>
      )}

      {/* Customer Receipt Actions */}
      {data?.paymentType === PAYMENT_TYPE.CUSTOMER_RECEIPT && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmailDialogMode('print');
              setIsEmailDialogOpen(true);
            }}
            disabled={submitting}
          >
            Print Receipt
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmailDialogMode('email');
              setIsEmailDialogOpen(true);
            }}
            disabled={submitting}
          >
            Email Receipt
          </Button>
        </div>
      )}

      {/* Vertical Separator */}
      {paymentId && (
        <>
          <div className="w-px h-4 bg-[var(--border)] mx-1" />
          
          {/* Navigation */}
          <div className="flex items-center gap-1">
            <Button variant="secondary"
              onClick={onPrev} 
              disabled={!onPrev}
              className="btn btn-secondary btn-sm p-1 min-w-0"
              title={t('manager.buttons.previousPayment')}
            >
              { }
              <span className="material-symbols-outlined text-[18px]">chevron_left</span>
            </Button>
            <Button variant="secondary"
              onClick={onNext} 
              disabled={!onNext}
              className="btn btn-secondary btn-sm p-1 min-w-0"
              title={t('manager.buttons.nextPayment')}
            >
              { }
              <span className="material-symbols-outlined text-[18px]">chevron_right</span>
            </Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <SlideOver
      isOpen={true}
      onClose={onClose}
      title={paymentId ? (data?.paymentNumber || '...') : t('manager.newEntry')}
      subtitle={paymentId && data ? (() => {
        const transKey = 'manager.options.' + data.paymentType.replace(/_([a-z])/g, g => g[1].toUpperCase());
        const translated = t(transKey as Parameters<typeof t>[0]);
        const fallback = data.paymentType.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        return `${formatLocalDate(data.paymentDate)} · ${translated === transKey ? fallback : translated}`;
      })() : undefined}
      actions={paymentId ? actionsContent : undefined}
      width="w-[90vw] max-w-5xl xl:w-2/3"
      footer={!paymentId ? (
        <div className="flex items-center justify-end gap-3 w-full">
          <Button variant="secondary" type="button" onClick={onClose} disabled={submitting}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" form="create-payment-form" variant="primary" className="bg-[#006b5c] hover:bg-[#005246] border-none text-white" loading={submitting}>
            {submitting ? tCommon('saving') : t('createEntry')}
          </Button>
        </div>
      ) : undefined}
    >
      {loading ? (
        <div className="flex flex-col items-center justify-center py-12 opacity-50">
            {/* eslint-disable-next-line i18next/no-literal-string -- Material symbol identifier */}
            <span className="material-symbols-outlined animate-spin text-3xl mb-2">sync</span>
            <p className="text-sm font-medium">{t('loadingEllipsis')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {!paymentId ? (
              <form id="create-payment-form" onSubmit={(e) => { e.preventDefault(); handleCreate(); }} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.type')}</label>
                    <select 
                      className="input w-full"
                      value={form.paymentType}
                      onChange={e => {
                        const payType = e.target.value;
                        setForm(prev => ({
                          ...prev,
                          paymentType: payType,
                          partyId: '', // Reset selected party when type changes
                          glAccountBank: bankManuallySelected
                            ? prev.glAccountBank
                            : resolveDefaultBankForMode(payType, prev.modeOfPayment, gl),
                          lines: payType.startsWith('direct_') && prev.lines.length === 0
                            ? [{ id: Math.random().toString(), accountId: '', amount: '', memo: '' }]
                            : prev.lines
                        }));
                      }}
                      required
                    >
                      <option value={PAYMENT_TYPE.CUSTOMER_RECEIPT}>{t('manager.options.customerReceipt')}</option>
                      <option value={PAYMENT_TYPE.SUPPLIER_PAYMENT}>{t('manager.options.supplierPayment')}</option>
                      <option value={PAYMENT_TYPE.CUSTOMER_REFUND}>{t('manager.options.customerRefund')}</option>
                      <option value={PAYMENT_TYPE.SUPPLIER_REFUND}>{t('manager.options.supplierRefund')}</option>
                      <option value={PAYMENT_TYPE.DIRECT_RECEIPT}>{t('manager.options.directReceipt')}</option>
                      <option value={PAYMENT_TYPE.DIRECT_PAYMENT}>{t('manager.options.directPayment')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.mode')}</label>
                    <select 
                      className="input w-full"
                      value={form.modeOfPayment}
                      onChange={e => {
                        const newMode = e.target.value;
                        setForm(prev => ({
                          ...prev,
                          modeOfPayment: newMode,
                          glAccountBank: bankManuallySelected
                            ? prev.glAccountBank
                            : resolveDefaultBankForMode(prev.paymentType, newMode, gl),
                        }));
                      }}
                      required
                    >
                      <option value="Cash">{t('manager.options.cash')}</option>
                      <option value="EFT">{t('manager.options.eft')}</option>
                      <option value="Credit Card">{t('manager.options.creditCard')}</option>
                      <option value="Cheque">{t('manager.options.cheque')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  {!form.paymentType.startsWith('direct_') && (
                    <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">
                      {form.paymentType.startsWith('customer_') ? t('customer') : t('supplier')}
                    </label>
                  )}
                  {form.paymentType.startsWith('customer_') ? (
                    <CustomerSelect 
                      value={form.partyId}
                      onChange={(acc) => setForm({
                        ...form, 
                        partyId: acc?.customerId || '', 
                        currencyCode: form.glAccountBank ? form.currencyCode : (acc?.currencyCode || baseCurrency)
                      })}
                      required
                    />
                  ) : form.paymentType.startsWith('supplier_') ? (
                    <SupplierSelect 
                      value={form.partyId}
                      onChange={(sup) => setForm({
                        ...form, 
                        partyId: sup?.vendorId || '', 
                        currencyCode: form.glAccountBank ? form.currencyCode : (sup?.currencyCode || baseCurrency)
                      })}
                      required
                    />
                  ) : (
                    <>
                      <div className="mt-6">
                        <table className="table-lines w-full text-sm">
                          <thead>
                            <tr>
                              <th>{t('manager.labels.glAccount')}</th>
                              <th className="w-[140px]">{t('manager.labels.amount')}</th>
                              <th>{t('manager.labels.memo')}</th>
                              <th className="w-10"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {form.lines.map((line) => (
                              <tr key={line.id}>
                                <td className="py-2 pr-2">
                                  <GLAccountSelect
                                    value={line.accountId}
                                    onChange={(val) => handleLineChange(line.id, 'accountId', val || '')}
                                    bankAccountOnly={false}
                                    required
                                  />
                                </td>
                                <td className="py-2 pr-2">
                                  <input
                                    type="number"
                                    step="0.01"
                                    className="input input-sm w-full"
                                    value={line.amount}
                                    onChange={(e) => handleLineChange(line.id, 'amount', e.target.value)}
                                    required
                                  />
                                </td>
                                <td className="py-2 pr-2">
                                  <input
                                    type="text"
                                    className="input input-sm w-full"
                                    value={line.memo}
                                    onChange={(e) => handleLineChange(line.id, 'memo', e.target.value)}
                                  />
                                </td>
                                <td className="py-2 text-right">
                                  <Button variant="ghost"
                                    type="button"
                                    className="btn btn-xs btn-circle btn-ghost text-[var(--text-muted)] hover:text-[var(--danger)]"
                                    onClick={() => handleRemoveLine(line.id)}
                                    disabled={form.lines.length === 1}
                                    title={form.lines.length === 1 ? "At least one line is required" : "Remove Line"}
                                  >
                                    { }
                            <span className="material-symbols-outlined text-[16px]">delete</span>
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="mt-2 text-left">
                          <Button variant="ghost"
                            type="button"
                            className="btn btn-xs btn-ghost text-[var(--accent)]"
                            onClick={handleAddLine}
                          >
                            {t('manager.buttons.addLine')}
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.totalAmount')}</label>
                    <div className="relative">
                      <input 
                        type="number"
                        step="0.01"
                        className="input w-full pr-12"
                        value={form.totalAmount}
                        onChange={e => setForm({...form, totalAmount: e.target.value})}
                        required
                        readOnly={form.paymentType.startsWith('direct_')}
                        title={form.paymentType.startsWith('direct_') ? "Total amount is calculated from the lines below" : undefined}
                        placeholder={t('manager.placeholders.amount')}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold opacity-40">
                        {form.currencyCode}
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.date')}</label>
                    <input 
                      type="date"
                      className="input w-full"
                      value={form.paymentDate}
                      onChange={e => setForm({...form, paymentDate: e.target.value})}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.glBank')}</label>
                  <GLAccountSelect 
                    value={form.glAccountBank}
                    onChange={(val, acc) => {
                      setBankManuallySelected(true);
                      setForm({
                        ...form, 
                        glAccountBank: val || '',
                        currencyCode: acc?.currencyCode || form.currencyCode
                      });
                    }}
                    bankAccountOnly={true}
                    required
                  />
                  {form.glAccountBank && (
                    <div className="mt-1.5 flex items-center gap-1.5 px-1">
                      { }
                      <span className="material-symbols-outlined text-[14px] text-[var(--text-muted)]">payments</span>
                      <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] tracking-wider">
                        {t('manager.labels.settlementCurrency')}: <span className="text-[var(--accent)]">{form.currencyCode}</span>
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">{t('manager.labels.reference')}</label>
                  <input 
                    type="text"
                    className="input w-full"
                    value={form.referenceNumber}
                    onChange={e => setForm({...form, referenceNumber: e.target.value})}
                    placeholder={t('manager.placeholders.reference')}
                  />
                </div>
              </form>            ) : (
              <div className="space-y-6">
                  <>
                    {/* Metadata Section (Mirror GL View) */}
                    <div className="card space-y-3 p-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                        <div>
                          <span className="block text-sm font-medium text-[var(--text-muted)] mb-1">{t('manager.labels.party')}</span>
                          <span className="text-[var(--text-primary)] font-medium">{data?.partyName || '—'}</span>
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-[var(--text-muted)] mb-1">{t('manager.labels.status')}</span>
                          <StateBadge state={data?.stateCode as ValidState} />
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-[var(--text-muted)] mb-1">{t('manager.labels.mode')}</span>
                          <span className="text-[var(--text-primary)] font-medium">{data?.modeOfPayment}</span>
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-[var(--text-muted)] mb-1">{t('manager.labels.reference')}</span>
                          <span className="text-[var(--text-primary)]">{data?.referenceNumber || '—'}</span>
                        </div>
                        {!data?.paymentType?.startsWith('direct_') && (
                          <div>
                            <span className="block text-sm font-medium text-[var(--text-muted)] mb-1">{t('manager.labels.unallocatedAmount')}</span>
                            <span className="text-[var(--accent)] font-bold">{formatAmount(parseFloat(data?.unallocatedAmount || '0'), data?.currencyCode || baseCurrency)}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Direct Payment Lines */}
                    {data?.paymentType?.startsWith('direct_') && data.lines && data.lines.length > 0 && (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-[var(--border)] overflow-hidden bg-[var(--bg-card)]">
                          <table className="w-full text-sm text-left">
                            <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border)] text-[var(--text-primary)] font-semibold text-xs uppercase tracking-wider">
                              <tr>
                                <th className="px-5 py-3">{t('manager.labels.glAccount')}</th>
                                <th className="px-5 py-3 text-right">{t('manager.labels.amount')}</th>
                                <th className="px-5 py-3">{t('manager.labels.memo')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)]">
                              {data.lines.map((l: PaymentLine, idx: number) => (
                                <tr key={idx} className="hover:bg-[var(--bg-card-hover)] transition-colors">
                                  <td className="px-5 py-3">
                                    <div>{l.accountName}</div>
                                  </td>
                                  <td className="px-5 py-3 text-right">
                                    {formatAmount(parseFloat(l.amount), data.currencyCode)}
                                  </td>
                                  <td className="px-5 py-3">{l.memo || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Ledger Impact */}
                    {isSubmitted && (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-[var(--border)] overflow-hidden bg-[var(--bg-card)]">
                          {loadingJournal ? (
                            <div className="flex justify-center items-center py-12">
                              <span className="loading loading-spinner text-[var(--text-muted)]"></span>
                            </div>
                          ) : journalEntry?.lines ? (
                            <table className="w-full text-sm text-left">
                              <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border)] text-[var(--text-primary)] font-semibold text-xs uppercase tracking-wider">
                                <tr>
                                  <th className="px-5 py-3">{t('manager.columns.customer')}</th>
                                  <th className="px-5 py-3 text-right">{t('manager.columns.debit')}</th>
                                  <th className="px-5 py-3 text-right">{t('manager.columns.credit')}</th>
                                  <th className="px-5 py-3">{t('manager.columns.memo')}</th>
                                </tr>
                              </thead>
                                <tbody className="divide-y divide-[var(--border)]">
                                  {(journalEntry.lines as Record<string, unknown>[]).map((l: Record<string, unknown>, idx: number) => (
                                    <tr key={idx} className="hover:bg-[var(--bg-card-hover)] transition-colors">
                                      <td className="px-5 py-3">
                                        <div>{String(l.accountCode)} - {String(l.accountName)}</div>
                                      </td>
                                      <td className="px-5 py-3 text-right">
                                        {parseFloat(String(l.debit)) > 0 ? formatAmount(parseFloat(String(l.debit)), String(journalEntry.currencyCode)) : '—'}
                                      </td>
                                      <td className="px-5 py-3 text-right">
                                        {parseFloat(String(l.credit)) > 0 ? formatAmount(parseFloat(String(l.credit)), String(journalEntry.currencyCode)) : '—'}
                                      </td>
                                      <td className="px-5 py-3">
                                        {String(l.memo) || '—'}
                                      </td>
                                    </tr>
                                  ))}
                                  {/* Totals Row */}
                                  <tr className="bg-[var(--bg-secondary)] border-t border-[var(--border)]">
                                    <td className="px-5 py-3 text-right uppercase tracking-wider text-xs">
                                      {t('manager.messages.total')}
                                    </td>
                                    <td className="px-5 py-3 text-right">
                                      {formatAmount((journalEntry.lines as Record<string, unknown>[]).reduce((s: number, l: Record<string, unknown>) => s + parseFloat(String(l.debit) || '0'), 0), String(journalEntry.currencyCode))}
                                    </td>
                                    <td className="px-5 py-3 text-right">
                                      {formatAmount((journalEntry.lines as Record<string, unknown>[]).reduce((s: number, l: Record<string, unknown>) => s + parseFloat(String(l.credit) || '0'), 0), String(journalEntry.currencyCode))}
                                    </td>
                                    <td></td>
                                  </tr>
                                </tbody>
                            </table>
                          ) : (
                            <div className="p-8 text-center text-[var(--text-muted)] text-sm">
                              {t('manager.messages.noLedgerLines')}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Allocation History */}
                    {data?.allocations && data.allocations.length > 0 && (
                      <div className="mt-6">
                        <h3 className="section-heading mb-3">
                          {/* eslint-disable-next-line i18next/no-literal-string -- Material symbol identifier */}
                          <span className="material-symbols-outlined">history</span>
                          {t('manager.messages.allocationHistory')}
                        </h3>
                        <div className="rounded-xl border border-[var(--border)] overflow-hidden bg-[var(--bg-card)]">
                          <table className="w-full text-sm text-left">
                            <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border)] text-[var(--text-primary)] font-semibold text-xs uppercase tracking-wider">
                              <tr>
                                <th className="px-5 py-3">{t('manager.columns.invoice')}</th>
                                <th className="px-5 py-3">{t('manager.columns.type')}</th>
                                <th className="px-5 py-3 text-right">{t('manager.columns.allocatedAmount')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)]">
                              {data.allocations.map((a) => {
                                const isSalesInv = a.referenceType as string === 'sales_invoice';
                                const isCreditNote = a.referenceType as string === 'sales_credit_note';
                                const isPurchInv = a.referenceType as string === 'purchase_invoice';
                                const linkUrl = isSalesInv ? routes.salesInvoices.detail(a.referenceId) : 
                                                isCreditNote ? routes.salesCreditNotes.detail(a.referenceId) :
                                                isPurchInv ? routes.supplierInvoices.detail(a.referenceId) :
                                                routes.purchaseDebitNotes.detail(a.referenceId);
                                return (
                                <tr key={a.allocationId} className="hover:bg-[var(--bg-card-hover)] transition-colors">
                                  <td className="px-5 py-3">
                                    <Link 
                                      href={linkUrl}
                                      className="font-semibold text-[var(--accent)] hover:underline"
                                    >
                                      {a.invoiceNumber || a.referenceId.slice(0, 8)}
                                    </Link>
                                  </td>
                                  <td className="px-5 py-3">
                                    <span className="text-[10px] px-1.5 py-0.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded text-[var(--text-secondary)] uppercase font-bold tracking-wider">
                                      {isSalesInv ? t('salesInv') : 
                                       isCreditNote ? 'Credit Note' :
                                       isPurchInv ? t('purchInv') : 
                                       'Debit Note'}
                                    </span>
                                  </td>
                                  <td className="px-5 py-3 text-right font-mono font-medium text-[var(--text-primary)]">
                                    {formatAmount(parseFloat(a.allocatedAmount), data.currencyCode)}
                                  </td>
                                </tr>
                              )})}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                  
                  {(isDraft || isSubmitted) && !data?.paymentType?.startsWith('direct_') && parseFloat(data?.unallocatedAmount || '0') > 0 && (
                  /* View: Allocation Controls */
                  <div className="flex-1 flex flex-col min-h-0 gap-6 mt-8 border-t border-[var(--border)] pt-6">
                    <h3 className="section-heading mb-2">{t('allocate')}</h3>
                    {loadingInvoices ? (
                      <div className="flex flex-col items-center justify-center flex-1 opacity-50">
                        {/* eslint-disable-next-line i18next/no-literal-string -- Material symbol identifier */}
                        <span className="material-symbols-outlined animate-spin text-3xl mb-4">sync</span>
                        <p className="text-sm font-medium">{t('manager.messages.loadingInvoices')}</p>
                      </div>
                    ) : outstandingInvoices.length > 0 ? (
                      <>
                        {data && (
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                            <div className="p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                              <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-bold">{t('manager.labels.paymentUnallocated')}</div>
                              <div className="text-xl font-bold mt-0.5 text-[var(--text-primary)]">
                                {formatAmount(parseFloat(data.unallocatedAmount), data.currencyCode)}
                              </div>
                            </div>
                            <div className="p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                              <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-bold">{t('manager.labels.totalOutstanding')}</div>
                              <div className="text-xl font-bold mt-0.5 text-[var(--text-primary)]">
                                {formatAmount(outstandingInvoices.reduce((sum, i) => sum + parseFloat(i.outstandingAmount), 0), data.currencyCode)}
                              </div>
                            </div>
                            <div className="p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                              <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-bold">{t('manager.labels.allocatedNow')}</div>
                              <div className="text-xl font-bold mt-0.5 text-[var(--text-primary)]">
                                {formatAmount(totalAllocatedNow, data.currencyCode)}
                              </div>
                            </div>
                            <div className={`p-3 rounded-lg border ${remainingToAllocate >= 0 ? 'bg-emerald-500/10 border-[var(--accent)]/30' : 'bg-red-500/10 border-red-500/30'}`}>
                              <div className={`text-[10px] uppercase tracking-wider font-bold ${remainingToAllocate >= 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>
                                {t('manager.labels.remainingToAllocate')}
                              </div>
                              <div className={`text-xl font-bold mt-0.5 ${remainingToAllocate >= 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>
                                {formatAmount(remainingToAllocate, data.currencyCode)}
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="h-[500px] border border-[var(--border)] rounded-md overflow-hidden bg-[var(--bg-card)] flex flex-col">
                          <DataGrid
                            gridKey="payment-allocation-grid"
                            rowData={outstandingInvoices}
                            columns={allocationColumns}
                            rowIdField="id"
                            fetchAll={true}
                            rowSelection="single"
                            onSelectionChanged={(rows) => setSelectedInvoice(rows[0] || null)}
                            context={{ handleToggle, t }}
                            renderHeader={({ searchInput }) => (
                              <div className="flex flex-col bg-[var(--bg-card)] border-b border-[var(--border)]">
                                <div className="flex items-center justify-between px-4 py-3">
                                  <div className="flex-1 max-w-sm">
                                    {searchInput}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={handleAutoAllocateOldestFirst}
                                      disabled={submitting || outstandingInvoices.length === 0 || parseFloat(data?.unallocatedAmount || '0') <= 0}
                                    >
                                      {t('manager.buttons.autoAllocate')}
                                    </Button>
                                    <Button
                                      onClick={() => setPartialModalOpen(true)}
                                      disabled={!selectedInvoice}
                                      className="btn btn-secondary btn-sm disabled:opacity-50 disabled:cursor-not-allowed"
                                      title={!selectedInvoice ? t('manager.messages.selectRowForPartial') : ""}
                                    >
                                      {t('manager.messages.partial')}
                                    </Button>
                                    <Button
                                      variant={isDraft ? 'secondary' : 'primary'}
                                      size="sm"
                                      onClick={() => submitAllocations(false)}
                                      disabled={submitting || totalAllocatedNow <= 0 || remainingToAllocate < 0}
                                    >
                                      {submitting ? t('submitting') : t('manager.buttons.saveAllocations')}
                                    </Button>
                                    {isDraft && (
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        onClick={() => submitAllocations(true)}
                                        disabled={submitting || totalAllocatedNow <= 0 || remainingToAllocate < 0}
                                      >
                                        {submitting ? t('submitting') : t('manager.buttons.saveAndSubmit')}
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center flex-1 opacity-60 border border-dashed border-[var(--border)] rounded-xl m-4 bg-[var(--bg-secondary)]/50">
                        { }
                          <span className="material-symbols-outlined text-4xl mb-4 text-[var(--text-muted)]">receipt_long</span>
                        <p className="text-sm font-medium text-[var(--text-secondary)]">{t('manager.messages.noOutstandingInvoices')}</p>
                      </div>
                    )}
                  </div>
                  )}
              </div>
            )}
          </div>
        )}
      <PartialAllocationModal
        isOpen={partialModalOpen}
        onClose={() => setPartialModalOpen(false)}
        invoice={selectedInvoice}
        currencyCode={data?.currencyCode || baseCurrency}
        maxAvailable={data ? parseFloat(data.unallocatedAmount) - totalAllocatedNow + (selectedInvoice?.pendingAllocation || 0) : 0}
        onSave={(invoiceId, amount, discountAmount) => {
          setOutstandingInvoices(prev => prev.map(p => p.id === invoiceId ? { ...p, pendingAllocation: amount, pendingDiscountAmount: discountAmount } : p));
        }}
      />
      {data && (
        <EmailDocumentDialog
          isOpen={isEmailDialogOpen}
          mode={emailDialogMode}
          orderId={data.paymentId}
          orderNumber={data.paymentNumber}
          supplierId={isSupplierPayment ? data.partyId : undefined}
          customerId={isCustomerReceipt ? data.partyId : undefined}
          hookSlug={isSupplierPayment ? 'supplier-remittance-advice' : 'customer-payment-receipt'}
          title={
            emailDialogMode === 'print'
              ? isSupplierPayment
                ? 'Print Remittance Advice'
                : 'Print Payment Receipt'
              : isSupplierPayment
                ? 'Email Remittance Advice'
                : 'Email Payment Receipt'
          }
          defaultSubjectPrefix={isSupplierPayment ? 'Remittance Advice' : 'Payment Receipt'}
          documentName={isSupplierPayment ? 'Remittance Advice' : 'Payment Receipt'}
          targetId={data.paymentId}
          contextSlug={
            isSupplierPayment
              ? DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE
              : DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT
          }
          onClose={() => setIsEmailDialogOpen(false)}
          onSuccess={() => {
            setIsEmailDialogOpen(false);
            if (emailDialogMode !== 'print') {
              toast.success(
                isSupplierPayment
                  ? 'Remittance advice email queued successfully!'
                  : 'Payment receipt email queued successfully!',
              );
            }
          }}
          onPreview={(customText) => handleGeneratePaymentDocumentPdf(customText)}
        />
      )}
    </SlideOver>
  );
}