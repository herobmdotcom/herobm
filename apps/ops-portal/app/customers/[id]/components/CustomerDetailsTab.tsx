"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "react-hot-toast";

import { FrontendEnrichmentDecorator } from "@/components/shared/FrontendEnrichmentDecorator";
import { formatAmount } from "@/lib/currency";
import ActivityTimeline, { TimelineEvent } from "@/components/shared/ActivityTimeline";
import { StateName } from "@/components/StateBadge";
import { ValidState } from "@/types/states";
import GroupSelect from "@/components/shared/GroupSelect";
import * as api from "@herobm/sdk";
import { Button } from '@/components/shared/Button';
import { DynamicForm } from '@/components/DynamicForm';
import { reportError } from '@/lib/api';
import CustomerSelect from "@/components/shared/CustomerSelect";
import DiscountMatrixSlideOver from "@/components/shared/DiscountMatrixSlideOver";
import InheritedSelect from "@/components/shared/InheritedSelect";
import InheritedNumberInput from "@/components/shared/InheritedNumberInput";
import { useInheritance, useGroup } from "@/hooks/useInheritance";
import { useSettings } from "@/components/SettingsProvider";
import {
  CURRENCIES,
  COUNTRIES,
  CUSTOMER_STATE,
  getCurrencyForCountry,
} from "@herobm/shared";
import type { Customer } from "../useCustomer";

interface CustomerDetailsTabProps {
  customer: Customer | null;
  dto: Partial<api.UpdateCustomerDto>;
  isEditable: boolean;
  saving: boolean;
  updateField: (field: keyof api.UpdateCustomerDto, value: unknown) => void;
  saveField: (field: keyof api.UpdateCustomerDto, value: unknown) => Promise<void>;
  canManageCredit: boolean;
  taxPositions: api.TaxPositionResponseDto[];
  tradingTerms: api.TradingTermResponseDto[];
  hasDiscountRules: boolean;
  creditAssessment: api.CreditAssessmentResponseDto | null;
  accountGroups: api.CustomerGroupResponseDto[];
  paramsId: string;
  onPrintStatement?: () => void;
  onEmailStatement?: () => void;
  onPrintOverdueNotice?: () => void;
  onEmailOverdueNotice?: () => void;
}

export function CustomerDetailsTab({
  customer,
  dto,
  isEditable,
  saving,
  updateField,
  saveField,
  canManageCredit,
  taxPositions,
  tradingTerms,
  hasDiscountRules,
  creditAssessment,
  accountGroups,
  paramsId,
  onPrintStatement,
  onEmailStatement,
  onPrintOverdueNotice,
  onEmailOverdueNotice,
}: CustomerDetailsTabProps) {
  const t = useTranslations();
  const tCommon = useTranslations("common");
  const { baseCurrency, app } = useSettings();
  const [showDiscounts, setShowDiscounts] = useState(false);
  const [customerMetadataSchema, setCustomerMetadataSchema] = useState<Record<string, unknown> | null>(null);
  const [parentCustomerName, setParentCustomerName] = useState<string>(
    customer?.parentCustomerName || "",
  );

  useEffect(() => {
    setParentCustomerName(customer?.parentCustomerName || "");
  }, [customer?.parentCustomerId, customer?.parentCustomerName]);

  useEffect(() => {
    api.organizationsControllerGetSettings()
      .then((res) => {
        if (res.data?.customerMetadataSchema) {
          setCustomerMetadataSchema(res.data.customerMetadataSchema as Record<string, unknown>);
        }
      })
      .catch((err) => {
        reportError(err, 'CustomerDetailsTab:fetchSettings');
      });
  }, []);

  if (!customer) return null;

  const selectedGroup = useGroup(accountGroups, dto?.customerGroupId);
  const groupLabel = selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group';
  const customerAny = dto as unknown as Record<string, unknown>;

  const creditHoldInheritance = useInheritance([
    { 
      value: (selectedGroup?.isOnCreditHold ?? customerAny?.customerGroupIsOnCreditHold) === true
        ? 'true'
        : (selectedGroup?.isOnCreditHold ?? customerAny?.customerGroupIsOnCreditHold) === false
          ? 'false'
          : null, 
      sourceLabel: groupLabel
    }
  ]);

  const taxPositionInheritance = useInheritance([
    { value: selectedGroup?.taxPositionId ?? (customerAny?.customerGroupTaxPositionId as string | undefined), sourceLabel: groupLabel },
    { value: app?.defaultCustomerTaxPositionId, sourceLabel: 'System Default' }
  ]);

  const tradingTermsInheritance = useInheritance([
    { value: selectedGroup?.tradingTermsId ?? (customerAny?.customerGroupTradingTermsId as string | undefined) ?? (dto?.tradingTermsId ? null : (customerAny?.effectiveTradingTermsId as string | undefined)), sourceLabel: groupLabel },
    { value: app?.defaultCustomerTermsId, sourceLabel: 'System Default' }
  ]);

  const creditLimitInheritance = useInheritance([
    { value: selectedGroup?.creditLimit ?? (customerAny?.customerGroupCreditLimit as string | undefined) ?? (dto?.creditLimit ? null : (customerAny?.effectiveCreditLimit as string | undefined)), sourceLabel: groupLabel }
  ]);

  const earlyPaymentDiscountInheritance = useInheritance([
    { value: (selectedGroup as { earlyPaymentDiscount?: string })?.earlyPaymentDiscount ?? (customerAny?.customerGroupEarlyPaymentDiscount as string | undefined) ?? (dto?.earlyPaymentDiscount ? null : (customerAny?.effectiveEarlyPaymentDiscount as string | undefined)), sourceLabel: groupLabel }
  ]);

  const earlyPaymentDiscountDaysInheritance = useInheritance([
    { value: (selectedGroup as { earlyPaymentDiscountDays?: number })?.earlyPaymentDiscountDays ?? (customerAny?.customerGroupEarlyPaymentDiscountDays as number | undefined) ?? (dto?.earlyPaymentDiscountDays !== undefined && dto?.earlyPaymentDiscountDays !== null ? null : (customerAny?.effectiveEarlyPaymentDiscountDays as number | undefined)), sourceLabel: groupLabel }
  ]);

  return (
    <>
      <div className="flex flex-col gap-3">
        {/* Basic Info Card */}
        <div id="info-section" className="card">
          <h3 className="section-heading">
            { }
            { }
            <span className="material-symbols-outlined">info</span>
            {t("customers.generalInfo")}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.name")} *
              </label>
              <input
                type="text"
                className="input"
                value={dto.name || ""}
                onChange={(e) => updateField("name", e.target.value)}
                onBlur={(e) => saveField("name", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.columns.customerNumber")}
              </label>
              <input
                type="text"
                className="input"
                value={customer.customerNumber}
                disabled
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.group")}
              </label>
              <GroupSelect
                type="customer"
                value={dto.customerGroupId || null}
                onChange={(val) => {
                  updateField("customerGroupId", val);
                  saveField("customerGroupId", val);
                }}
                disabled={!isEditable}
                placeholder={t("customers.placeholders.noAccountGroup")}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.parentCustomer")}
              </label>
              <CustomerSelect
                value={dto.parentCustomerId || null}
                onChange={(val) => {
                  const id = val?.customerId || null;
                  const name = val?.name || "";
                  updateField("parentCustomerId", id);
                  setParentCustomerName(name);
                  saveField("parentCustomerId", id);
                }}
                disabled={!isEditable}
                excludeId={paramsId}
                initialSearchTerm={parentCustomerName}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.country")} *
              </label>
              <select
                className="input"
                value={dto.billingAddressCountry || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  updateField("billingAddressCountry", val);
                  const newCurrency = getCurrencyForCountry(val);
                  if (newCurrency) {
                    updateField("currencyCode", newCurrency);
                  }
                }}
                onBlur={(e) => {
                  const val = e.target.value;
                  saveField("billingAddressCountry", val);
                  const newCurrency = getCurrencyForCountry(val);
                  if (newCurrency) {
                    saveField("currencyCode", newCurrency);
                  }
                }}
                disabled={!isEditable}
              >
                <option value="">{t("common.notConfigured")}</option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.notesCardHeading")}
              </label>
              <input
                type="text"
                className="input w-full"
                value={dto.notes || ""}
                onChange={(e) => updateField("notes", e.target.value)}
                onBlur={(e) => saveField("notes", e.target.value)}
                placeholder={t("common.notesCardPlaceholder")}
                disabled={!isEditable}
              />
            </div>
          </div>
        </div>

        {/* Credit Overview Card */}
        {canManageCredit && (() => {
          const netBalance = creditAssessment?.netOutstandingBalance ?? creditAssessment?.totalInvoiceBalance ?? 0;
          const glBalance = creditAssessment?.glBalance ?? 0;
          const discrepancy = Math.abs(netBalance - glBalance);
          const isReconciled = discrepancy < 0.01;
          const isInCredit = netBalance < -0.005;
          const isDue = netBalance > 0.005;
          const totalCredits = (creditAssessment?.totalCreditNoteBalance ?? 0) + (creditAssessment?.unallocatedPaymentBalance ?? 0);
          const effectiveLimitNum = parseFloat(
            String(
              dto.creditLimit !== null && dto.creditLimit !== undefined && dto.creditLimit !== ""
                ? dto.creditLimit
                : creditLimitInheritance.inheritedValue || "0"
            ) || "0"
          );

          const standingStatusText = customer.isSalesBlocked 
            ? t('customers.credit.blocked') 
            : t('customers.credit.goodStanding');

          const creditNotesLabel = (creditAssessment?.unallocatedPaymentBalance ?? 0) > 0
            ? t('customers.credit.creditsAndReceipts')
            : t('customers.credit.creditNotes');

          return (
            <div id="credit-overview-section" className="card">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2.5">
                  <h3 className="section-heading !mb-0 p-0 border-0">
                    Credit
                  </h3>
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    customer.isSalesBlocked 
                      ? 'bg-red-500/10 text-red-500 border border-red-500/20' 
                      : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${customer.isSalesBlocked ? 'bg-red-500' : 'bg-emerald-500'}`}></span>
                    {standingStatusText}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onPrintStatement && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onPrintStatement}
                      disabled={saving}
                    >
                      Print Statement
                    </Button>
                  )}
                  {onEmailStatement && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onEmailStatement}
                      disabled={saving}
                    >
                      Email Statement
                    </Button>
                  )}
                  {onPrintOverdueNotice && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onPrintOverdueNotice}
                      disabled={saving}
                    >
                      Print Overdue Notice
                    </Button>
                  )}
                  {onEmailOverdueNotice && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onEmailOverdueNotice}
                      disabled={saving}
                    >
                      Email Overdue Notice
                    </Button>
                  )}
                </div>
              </div>

              {/* Clean Flat Metric Row */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6">
                {/* 1. Net Position */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                    Net Position
                  </label>
                  <p className={`font-semibold text-lg ${isInCredit ? 'text-emerald-500' : isDue && (creditAssessment?.overdueInvoiceBalance ?? 0) > 0 ? 'text-red-500' : ''}`}>
                    {creditAssessment ? formatAmount(netBalance, dto.currencyCode || baseCurrency) : "—"}
                  </p>
                  {creditAssessment && (
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      {isReconciled 
                        ? `GL Reconciled (${formatAmount(glBalance, dto.currencyCode || baseCurrency)})` 
                        : `GL Discrepancy: ${formatAmount(discrepancy, dto.currencyCode || baseCurrency)} (GL: ${formatAmount(glBalance, dto.currencyCode || baseCurrency)})`
                      }
                    </p>
                  )}
                </div>

                {/* 2. Invoices */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                    Invoices
                  </label>
                  <p className="font-semibold text-lg">
                    {creditAssessment ? formatAmount(creditAssessment.totalInvoiceBalance, dto.currencyCode || baseCurrency) : "—"}
                  </p>
                </div>

                {/* 3. Credit Notes */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                    {creditNotesLabel}
                  </label>
                  <p className={`font-semibold text-lg ${totalCredits > 0 ? 'text-emerald-500' : ''}`}>
                    {creditAssessment ? formatAmount(totalCredits, dto.currencyCode || baseCurrency) : "—"}
                  </p>
                  {creditAssessment && (creditAssessment.unallocatedPaymentBalance ?? 0) > 0 && (
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      {(creditAssessment.totalCreditNoteBalance ?? 0) > 0
                        ? t('customers.credit.creditNotesBreakdown', {
                            creditNotes: formatAmount(creditAssessment.totalCreditNoteBalance ?? 0, dto.currencyCode || baseCurrency),
                            unallocated: formatAmount(creditAssessment.unallocatedPaymentBalance ?? 0, dto.currencyCode || baseCurrency),
                          })
                        : t('customers.credit.unallocatedPayments', {
                            amount: formatAmount(creditAssessment.unallocatedPaymentBalance ?? 0, dto.currencyCode || baseCurrency),
                          })}
                    </p>
                  )}
                </div>

                {/* 4. Overdue */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                    Overdue
                  </label>
                  <p className={`font-semibold text-lg ${(creditAssessment?.overdueInvoiceBalance ?? 0) > 0 ? 'text-red-500' : ''}`}>
                    {creditAssessment ? formatAmount(creditAssessment.overdueInvoiceBalance, dto.currencyCode || baseCurrency) : "—"}
                  </p>
                </div>

                {/* 5. Credit Limit */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                    Credit Limit
                  </label>
                  <p className="font-semibold text-lg">
                    {formatAmount(effectiveLimitNum, dto.currencyCode || baseCurrency)}
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Pricing & Tax Card */}
        <div id="pricing-section" className="card">
          <h3 className="section-heading">
            { }
            { }
            <span className="material-symbols-outlined">payments</span>
            FINANCIALS
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {/* ── Row 1 ── */}
            {/* 1. Currency */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.currency")} *
              </label>
              <select
                className="input"
                value={dto.currencyCode}
                onChange={(e) => {
                  updateField("currencyCode", e.target.value);
                  saveField("currencyCode", e.target.value);
                }}
                disabled={!isEditable}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} - {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. State */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.state")}
              </label>
              <div
                className={`flex items-center gap-3 pt-1.5 ${!isEditable ? "cursor-not-allowed" : "cursor-pointer"}`}
                onClick={() => {
                  if (!isEditable) return;
                  const newState =
                    dto.stateCode === CUSTOMER_STATE.ACTIVE
                      ? CUSTOMER_STATE.INACTIVE
                      : CUSTOMER_STATE.ACTIVE;
                  updateField("stateCode", newState);
                  saveField("stateCode", newState);
                }}
              >
                <div
                  className={`w-10 h-[22px] rounded-[11px] relative transition-colors duration-200 ${dto.stateCode === CUSTOMER_STATE.ACTIVE ? "bg-[var(--accent)]" : "bg-[var(--border)]"} ${!isEditable ? "opacity-50" : "opacity-100"}`}
                >
                  <div
                    // dark-mode-ok: white toggle switch thumb
                    className={`w-4 h-4 rounded-full bg-white absolute top-[3px] transition-all duration-200 ${dto.stateCode === CUSTOMER_STATE.ACTIVE ? "left-[21px]" : "left-[3px]"}`}
                  />
                </div>
                <span className="text-sm text-[var(--text-secondary)]">
                  {dto.stateCode ? (
                    <StateName state={dto.stateCode as ValidState} />
                  ) : (
                    ""
                  )}
                </span>
              </div>
            </div>

            {/* Empty column to align next row in 3-col desktop layout */}
            <div className="hidden xl:block"></div>

            {/* ── Row 2 ── */}
            {/* 4. Business Number */}
            <div>
              <label className="flex items-center text-xs font-medium mb-1.5 text-[var(--text-muted)] min-h-[16px]">
                {t("customers.fields.businessNumber")}
                <FrontendEnrichmentDecorator
                  field="customer.business_number"
                  country={dto.billingAddressCountry || ""}
                  value={dto.businessNumber || ""}
                  isSaving={saving}
                  onEnrich={(data) => {
                    if (data.name && data.name !== dto.name) {
                      updateField("name", data.name);
                      saveField("name", data.name);
                      toast.success(tCommon("enrichment.nameUpdated"));
                    }
                    if (
                      data.isTaxRegistered !== undefined &&
                      data.isTaxRegistered !== dto.isTaxRegistered
                    ) {
                      updateField("isTaxRegistered", data.isTaxRegistered);
                      saveField("isTaxRegistered", data.isTaxRegistered);
                      toast.success(tCommon("enrichment.taxUpdated"));
                    }
                  }}
                />
              </label>
              <input
                type="text"
                className="input"
                value={dto.businessNumber || ""}
                onChange={(e) => {
                  updateField("businessNumber", e.target.value);
                }}
                onBlur={(e) => {
                  saveField("businessNumber", e.target.value);
                }}
                disabled={!isEditable}
                placeholder="Enter business number..."
              />
            </div>

            {/* 5. Tax Registered */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.taxRegistered")}
              </label>
              <div
                className={`flex items-center gap-3 pt-1.5 ${!isEditable ? "cursor-not-allowed" : "cursor-pointer"}`}
                onClick={() => {
                  if (!isEditable) return;
                  updateField("isTaxRegistered", !dto.isTaxRegistered);
                  saveField("isTaxRegistered", !dto.isTaxRegistered);
                }}
              >
                <div
                  className={`w-10 h-[22px] rounded-[11px] relative transition-colors duration-200 ${dto.isTaxRegistered ? "bg-[var(--accent)]" : "bg-[var(--border)]"} ${!isEditable ? "opacity-50" : "opacity-100"}`}
                >
                  <div
                    // dark-mode-ok: white toggle switch thumb
                    className={`w-4 h-4 rounded-full bg-white absolute top-[3px] transition-all duration-200 ${dto.isTaxRegistered ? "left-[21px]" : "left-[3px]"}`}
                  />
                </div>
                <span className="text-sm text-[var(--text-secondary)]">
                  {dto.isTaxRegistered ? t("portal.yes") : t("portal.no")}
                </span>
              </div>
            </div>

            {/* 6. Tax Position */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.taxPosition")}
              </label>
              <InheritedSelect
                className="input"
                disabled={!isEditable}
                value={dto.taxPositionId || ""}
                onChange={(val) => {
                  const cleaned = val || null;
                  updateField("taxPositionId", cleaned);
                  saveField("taxPositionId", cleaned);
                }}
                options={taxPositions.map((pos) => ({
                  value: pos.taxPositionId,
                  label: pos.title,
                }))}
                inheritedValue={taxPositionInheritance.inheritedValue}
                inheritedSourceLabel={taxPositionInheritance.inheritedSourceLabel}
              />
            </div>

            {/* ── Row 3 ── */}
            {/* 7. Trading Terms */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("portal.tradingTerms")}
              </label>
              <InheritedSelect
                className="input"
                disabled={!isEditable || !canManageCredit}
                value={dto.tradingTermsId || ""}
                onChange={(val) => {
                  const cleaned = val || null;
                  updateField("tradingTermsId", cleaned);
                  saveField("tradingTermsId", cleaned);
                }}
                options={tradingTerms.map((term) => ({
                  value: term.tradingTermsId,
                  label: `${term.code} - ${term.description}`,
                }))}
                inheritedValue={tradingTermsInheritance.inheritedValue}
                inheritedSourceLabel={tradingTermsInheritance.inheritedSourceLabel}
              />
            </div>

            {/* 8. Credit Limit */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("portal.creditLimit")}
              </label>
              <InheritedNumberInput
                step="0.01"
                className="input w-full"
                value={dto.creditLimit || ""}
                onChange={(val) => {
                  updateField("creditLimit", val);
                }}
                onBlur={(e) => {
                  saveField("creditLimit", e.target.value ? e.target.value : null);
                }}
                disabled={!isEditable || !canManageCredit}
                placeholder="0.00"
                inheritedValue={creditLimitInheritance.inheritedValue}
                inheritedSourceLabel={creditLimitInheritance.inheritedSourceLabel}
              />
              {Boolean(creditLimitInheritance.inheritedSourceLabel && creditLimitInheritance.inheritedValue) && (
                <p
                  className="text-xs italic text-[var(--primary)] mt-1.5 truncate"
                  title={tCommon('options.inheritValue', {
                    label: creditLimitInheritance.inheritedValue || '',
                    source: creditLimitInheritance.inheritedSourceLabel || ''
                  })}
                >
                  {tCommon('options.inheritValue', {
                    label: creditLimitInheritance.inheritedValue || '',
                    source: creditLimitInheritance.inheritedSourceLabel || ''
                  })}
                </p>
              )}
            </div>

            {/* 9. Credit Hold */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("portal.creditHold")}
              </label>
              <InheritedSelect
                className="input"
                disabled={!isEditable || !canManageCredit}
                value={dto.isOnCreditHold === true ? 'true' : dto.isOnCreditHold === false ? 'false' : ''}
                onChange={(val) => {
                  const boolVal = val === 'true' ? true : val === 'false' ? false : null;
                  updateField("isOnCreditHold", boolVal);
                  saveField("isOnCreditHold", boolVal);
                }}
                options={[
                  { value: 'true', label: t("portal.yes") },
                  { value: 'false', label: t("portal.no") }
                ]}
                inheritedValue={creditHoldInheritance.inheritedValue}
                inheritedSourceLabel={creditHoldInheritance.inheritedSourceLabel}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.earlyPaymentDiscount")}
              </label>
              <div className="flex items-center gap-2">
                <div className="relative w-28 shrink-0">
                  <InheritedNumberInput
                    step="0.01"
                    placeholder="0.00"
                    className="input w-full pr-8"
                    value={(dto as { earlyPaymentDiscount?: string }).earlyPaymentDiscount ?? ""}
                     
                    onChange={(val: unknown) =>
                      updateField("earlyPaymentDiscount" as never, val)
                    }
                    onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                      saveField("earlyPaymentDiscount", e.target?.value ? String(e.target.value) : null)
                    }}
                    inheritedValue={earlyPaymentDiscountInheritance.inheritedValue}
                    inheritedSourceLabel={earlyPaymentDiscountInheritance.inheritedSourceLabel}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-medium text-slate-400 pointer-events-none text-sm">%</span>
                </div>
                {/* eslint-disable-next-line i18next/no-literal-string -- Simple word */}
                <span className="text-sm font-medium text-[var(--text-muted)] shrink-0">
                  in
                </span>
                <div className="relative w-28 shrink-0">
                  <InheritedNumberInput
                    placeholder="0"
                    className="input w-full pr-12"
                    value={(dto as { earlyPaymentDiscountDays?: number }).earlyPaymentDiscountDays ?? ""}
                     
                    onChange={(val: unknown) =>
                      updateField("earlyPaymentDiscountDays" as never, val)
                    }
                    onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                      saveField("earlyPaymentDiscountDays", e.target?.value !== "" ? Number(e.target.value) : null)
                    }}
                    inheritedValue={earlyPaymentDiscountDaysInheritance.inheritedValue}
                    inheritedSourceLabel={earlyPaymentDiscountDaysInheritance.inheritedSourceLabel}
                  />
                  {/* eslint-disable-next-line i18next/no-literal-string -- Simple word */}
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-medium text-slate-400 pointer-events-none text-sm">days</span>
                </div>
              </div>

              {Boolean(
                (earlyPaymentDiscountInheritance.inheritedSourceLabel || earlyPaymentDiscountDaysInheritance.inheritedSourceLabel) &&
                (earlyPaymentDiscountInheritance.inheritedValue || earlyPaymentDiscountDaysInheritance.inheritedValue)
              ) && (
                <p
                  className="text-xs italic text-[var(--primary)] mt-1.5 truncate"
                  title={tCommon('options.inheritValue', {
                    label: `${earlyPaymentDiscountInheritance.inheritedValue ?? '0'}% in ${earlyPaymentDiscountDaysInheritance.inheritedValue ?? '0'} days`,
                    source: earlyPaymentDiscountInheritance.inheritedSourceLabel || earlyPaymentDiscountDaysInheritance.inheritedSourceLabel || ''
                  })}
                >
                  {tCommon('options.inheritValue', {
                    label: `${earlyPaymentDiscountInheritance.inheritedValue ?? '0'}% in ${earlyPaymentDiscountDaysInheritance.inheritedValue ?? '0'} days`,
                    source: earlyPaymentDiscountInheritance.inheritedSourceLabel || earlyPaymentDiscountDaysInheritance.inheritedSourceLabel || ''
                  })}
                </p>
              )}
            </div>

            {/* 9. Discount Rules */}
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.discountRules")}
              </label>
              <Button
                variant="secondary"
                className="relative"
                onClick={() => setShowDiscounts(true)}
                disabled={!isEditable}
              >
                {t("customers.fields.manage")}
                {hasDiscountRules && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                  </span>
                )}
              </Button>
            </div>
          </div>

        </div>
        {/* Address & Contact Card */}
        <div id="address-section" className="card">
          <h3 className="section-heading">
            { }
            { }
            <span className="material-symbols-outlined">location_on</span>
            {t("customers.billing")}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.billingEmail")}
              </label>
              <input
                type="email"
                className="input"
                value={dto.emailAddress1 || ""}
                onChange={(e) =>
                  updateField("emailAddress1", e.target.value)
                }
                onBlur={(e) => saveField("emailAddress1", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.phone")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.telephone1 || ""}
                onChange={(e) => updateField("telephone1", e.target.value)}
                onBlur={(e) => saveField("telephone1", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.billingAddress")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.billingAddressLine1 || ""}
                onChange={(e) =>
                  updateField("billingAddressLine1", e.target.value)
                }
                onBlur={(e) => saveField("billingAddressLine1", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("portal.addressLine2")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.billingAddressLine2 || ""}
                onChange={(e) =>
                  updateField("billingAddressLine2", e.target.value)
                }
                onBlur={(e) => saveField("billingAddressLine2", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.city")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.billingAddressCity || ""}
                onChange={(e) =>
                  updateField("billingAddressCity", e.target.value)
                }
                onBlur={(e) => saveField("billingAddressCity", e.target.value)}
                disabled={!isEditable}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.state")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.billingAddressStateOrProvince || ""}
                onChange={(e) =>
                  updateField("billingAddressStateOrProvince", e.target.value)
                }
                onBlur={(e) =>
                  saveField("billingAddressStateOrProvince", e.target.value)
                }
                disabled={!isEditable}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("common.columns.postalCode")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.billingAddressPostalCode || ""}
                onChange={(e) =>
                  updateField("billingAddressPostalCode", e.target.value)
                }
                onBlur={(e) =>
                  saveField("billingAddressPostalCode", e.target.value)
                }
                disabled={!isEditable}
              />
            </div>
          </div>
        </div>


        {/* Bank Details Card */}
        <div id="bank-section" className="card h-fit">
          <h3 className="section-heading">
            { }
            { }
            <span className="material-symbols-outlined">
              account_balance
            </span>
            <span>{t("portal.bankDetails")}</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.bankAccountName")}
              </label>
              <input
                type="text"
                className="input w-full"
                value={dto.bankAccountName || ""}
                onChange={(e) =>
                  updateField("bankAccountName", e.target.value)
                }
                onBlur={(e) => saveField("bankAccountName", e.target.value)}
                disabled={!isEditable}
                placeholder="e.g. John Doe Pty Ltd"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                <span>BSB</span>
              </label>
              <input
                type="text"
                className="input"
                value={dto.bankBsb || ""}
                onChange={(e) => updateField("bankBsb", e.target.value)}
                onBlur={(e) => saveField("bankBsb", e.target.value)}
                disabled={!isEditable}
                placeholder="e.g. 062-000"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t("customers.fields.accountNumber")}
              </label>
              <input
                type="text"
                className="input"
                value={dto.bankAccountNumber || ""}
                onChange={(e) =>
                  updateField("bankAccountNumber", e.target.value)
                }
                onBlur={(e) =>
                  saveField("bankAccountNumber", e.target.value)
                }
                disabled={!isEditable}
                placeholder="e.g. 12345678"
              />
            </div>
          </div>
        </div>
        {/* Hierarchy Card */}
        {Boolean((customer as Customer)?.childAccounts && (customer as Customer).childAccounts!.length > 0) && (
          <div id="hierarchy-section" className="card h-fit">
            <h3 className="section-heading">
              { }
              { }
              <span className="material-symbols-outlined">
                account_tree
              </span>
              <span>{t("portal.hierarchy")}</span>
            </h3>
            <div className="grid grid-cols-1 gap-4">
              <div className="mt-4">
                <label className="block text-xs font-medium mb-2 text-[var(--text-muted)]">
                  {t("customers.fields.childAccounts", {
                    count: (customer as Customer).childAccounts?.length ?? 0,
                  })}
                </label>
                <div className="flex flex-col gap-2">
                  {(customer as Customer).childAccounts?.map((child) => (
                    <Link
                      key={child.customerId}
                      href={`/customers/${child.customerId}`}
                      className="flex items-center gap-3 p-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] hover: transition-all"
                    >
                      <div className="w-8 h-8 rounded-full bg-[var(--accent)]/10 flex items-center justify-center text-[var(--accent)] font-semibold shrink-0">
                        {child.name.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm truncate">
                          {child.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] truncate">
                          {child.customerNumber}
                        </div>
                      </div>
                      { }
                      { }
                      <span className="material-symbols-outlined text-[var(--text-muted)]">
                        chevron_right
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Custom Fields Card */}
        {!!(customerMetadataSchema?.properties && typeof customerMetadataSchema.properties === 'object' && Object.keys(customerMetadataSchema.properties).length > 0) && (
          <div id="custom-fields-section" className="card">
            <h3 className="section-heading">
              <span className="material-symbols-outlined">tune</span>
              <span>{t("customers.customFields")}</span>
            </h3>
            <DynamicForm
              schema={customerMetadataSchema}
              data={(dto.metadata || customer.metadata || {}) as Record<string, unknown>}
              onChange={(newMetadata) => {
                updateField("metadata" as never, newMetadata);
              }}
              onBlur={(newMetadata) => {
                saveField("metadata" as never, newMetadata);
              }}
              readOnly={!isEditable}
            />
          </div>
        )}

        <div id="activity-section" className="card">
          <ActivityTimeline events={(customer.events as unknown as TimelineEvent[]) || []} />
        </div>
      </div>

      <DiscountMatrixSlideOver
        open={showDiscounts}
        onClose={() => setShowDiscounts(false)}
        ownerLabel={
          customer ? `${customer.customerNumber} — ${customer.name}` : ""
        }
        customerId={paramsId}
      />
    </>
  );
}
