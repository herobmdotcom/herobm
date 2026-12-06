'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import * as api from '@herobm/sdk';
import { toast } from 'react-hot-toast';
import { useAutoSaveEntity } from '@/hooks/useAutoSaveEntity';
import { useTaxPositions, useTradingTerms, useCustomerGroups } from '@/hooks/useReferenceData';
import { CUSTOMER_STATE } from '@herobm/shared';
import type { ValidState } from '@/types/states';
import { getErrorMessage } from '@herobm/shared';

export type Customer = api.CustomerResponseDto & { parentCustomerName?: string | null; childAccounts?: { customerId: string; name: string; customerNumber?: string }[] };

function mapCustomerToUpdateDto(e: Customer): Required<api.UpdateCustomerDto> {
  return {
    stateCode: e.stateCode as api.UpdateCustomerDtoStateCode,
    metadata: (e.metadata ?? undefined) as api.UpdateCustomerDtoMetadata,
    organizationId: e.organizationId,
    customerNumber: e.customerNumber,
    name: e.name,
    billingAddressLine1: e.billingAddressLine1,
    billingAddressLine2: e.billingAddressLine2,
    billingAddressCity: e.billingAddressCity,
    billingAddressStateOrProvince: e.billingAddressStateOrProvince,
    billingAddressPostalCode: e.billingAddressPostalCode,
    billingAddressCountry: e.billingAddressCountry,
    telephone1: e.telephone1,
    fax: e.fax,
    emailAddress1: e.emailAddress1,
    customerGroupId: e.customerGroupId,
    taxPositionId: e.taxPositionId,
    currencyCode: e.currencyCode,
    notes: e.notes,
    bankAccountName: e.bankAccountName,
    bankBsb: e.bankBsb,
    bankAccountNumber: e.bankAccountNumber,
    businessNumber: e.businessNumber,
    isTaxRegistered: e.isTaxRegistered,
    creditLimit: e.creditLimit,
    isOnCreditHold: e.isOnCreditHold,
    tradingTermsId: e.tradingTermsId,
    overrideCreditHoldUntil: e.overrideCreditHoldUntil,
    earlyPaymentDiscount: e.earlyPaymentDiscount,
    earlyPaymentDiscountDays: e.earlyPaymentDiscountDays,
    parentCustomerId: e.parentCustomerId,
  } as Required<api.UpdateCustomerDto>;
}

/* ── Hook ────────────────────────────────────────────────────────── */

export function useAccount(id: string) {
  const t = useTranslations();

  /* ── Extra state ─────────────────────────────────────────────── */
  const { taxPositions } = useTaxPositions();
  const { tradingTerms } = useTradingTerms();
  const { customerGroups: accountGroups } = useCustomerGroups();
  const [hasDiscountRules, setHasDiscountRules] = useState(false);
  const [creditAssessment, setCreditAssessment] = useState<api.CreditAssessmentResponseDto | null>(null);

  /* ── Auto Save Hook ──────────────────────────────────────────── */
  const fetchFn = async (customerId: string) => {
    const [dataRes, rulesRes, creditRes] = await Promise.all([
      api.customersControllerFindOne(customerId),
      api.discountMatrixControllerList({ ownerType: 'customer', customerId }).catch(() => ({ data: [] })),
      api.customersControllerGetCreditAssessment(customerId).catch(() => ({ data: null }))
    ]);
    setHasDiscountRules(rulesRes.data && rulesRes.data.length > 0);
    setCreditAssessment(creditRes.data);
    return dataRes as unknown as { data: Customer };
  };

  const {
    entity: customer,
    setEntity: setAccount,
    dto,
    setDto,
    loading,
    saving,
    isDirty,
    loadEntity: loadAccount,
    updateField,
    saveField,
    handleSave,
  } = useAutoSaveEntity<Customer, api.UpdateCustomerDto>({
    id,
    fetchFn,
    updateFn: (id, dto) => api.customersControllerUpdate(id, dto),
    mapEntityToDto: mapCustomerToUpdateDto,
  });

  const isEditable = customer?.stateCode !== CUSTOMER_STATE.ARCHIVED;
  const [isArchiving, setIsArchiving] = useState(false);

  /* ── Archive / Unarchive ────────────────────────────────────── */

  const [isSaving, setIsSaving] = useState(false);

  const archiveAccount = async () => {
    if (!confirm(t('confirm.archiveOrder'))) return;
    setIsArchiving(true);
    try {
      await api.customersControllerArchive(id);
      toast.success(t('toast.orderArchived'));
      const refreshedRes = await api.customersControllerFindOne(id);
      const refreshed = refreshedRes.data;
      setAccount(refreshed);
      setDto(mapCustomerToUpdateDto(refreshed));
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setIsArchiving(false);
    }
  };

  const unarchiveAccount = async () => {
    setIsArchiving(true);
    try {
      await api.customersControllerUnarchive(id);
      toast.success(t('toast.orderUnarchived'));
      const refreshedRes = await api.customersControllerFindOne(id);
      const refreshed = refreshedRes.data;
      setAccount(refreshed);
      setDto(mapCustomerToUpdateDto(refreshed));
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  /* ── Public API ─────────────────────────────────────────────── */

  return {
    customer,
    loading,
    saving: saving || isSaving,
    dto: dto as Partial<api.UpdateCustomerDto>,
    isDirty,
    isEditable,
    taxPositions,
    tradingTerms,
    accountGroups,
    hasDiscountRules,
    creditAssessment,

    // Field helpers
    updateField,
    saveField,
    handleSave,

    // Actions
    archiveAccount,
    unarchiveAccount,
    loadAccount,
  };
}
