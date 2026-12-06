'use client';

import * as api from '@herobm/sdk';
import { useAutoSaveEntity } from '@/hooks/useAutoSaveEntity';
import { useTaxPositions, useTradingTerms, useSupplierGroups } from '@/hooks/useReferenceData';

export type Supplier = api.SupplierResponseDto;

function mapSupplierToUpdateDto(e: Supplier): Required<api.UpdateSupplierDto> {
  return {
    earlyPaymentDiscount: e.earlyPaymentDiscount ?? undefined,
    earlyPaymentDiscountDays: e.earlyPaymentDiscountDays ?? undefined,
    stateCode: e.stateCode as api.UpdateSupplierDtoStateCode,
    metadata: (e.metadata ?? undefined) as api.UpdateSupplierDtoMetadata,
    organizationId: e.organizationId,
    vendorNumber: e.vendorNumber,
    name: e.name,
    address1Line1: e.address1Line1 ?? undefined,
    address1Line2: e.address1Line2 ?? undefined,
    address1City: e.address1City ?? undefined,
    address1StateOrProvince: e.address1StateOrProvince ?? undefined,
    address1PostalCode: e.address1PostalCode ?? undefined,
    address1Country: e.address1Country,
    telephone1: e.telephone1 ?? undefined,
    fax: e.fax ?? undefined,
    emailAddress1: e.emailAddress1 ?? undefined,
    tradingTermsId: e.tradingTermsId ?? undefined,
    creditLimit: e.creditLimit ?? undefined,
    isPurchasingBlocked: e.isPurchasingBlocked,
    purchasingBlockReason: (e.purchasingBlockReason ?? undefined) as api.UpdateSupplierDtoPurchasingBlockReason,
    isPaymentBlocked: e.isPaymentBlocked,
    paymentBlockReason: (e.paymentBlockReason ?? undefined) as api.UpdateSupplierDtoPaymentBlockReason,
    blockNotes: e.blockNotes ?? undefined,
    supplierGroupId: e.supplierGroupId ?? undefined,
    currencyCode: e.currencyCode ?? undefined,
    notes: e.notes ?? undefined,
    bankAccountName: e.bankAccountName ?? undefined,
    bankBsb: e.bankBsb ?? undefined,
    bankAccountNumber: e.bankAccountNumber ?? undefined,
    businessNumber: e.businessNumber ?? undefined,
    isTaxRegistered: e.isTaxRegistered,
    taxPositionId: e.taxPositionId ?? undefined,
  } as Required<api.UpdateSupplierDto>;
}

export function useSupplier(id: string) {
  const { taxPositions } = useTaxPositions();
  const { tradingTerms: availableTradingTerms } = useTradingTerms();
  const { supplierGroups } = useSupplierGroups();

  const fetchFn = async (supplierId: string) => {
    const res = await api.suppliersControllerFindOne(supplierId);
    return res as unknown as { data: Supplier };
  };

  const {
    entity: supplier,
    setEntity: setSupplier,
    dto,
    setDto,
    loading,
    saving,
    setSaving,
    isDirty,
    loadEntity: loadSupplier,
    updateField,
    saveField,
    handleSave,
  } = useAutoSaveEntity<Supplier, api.UpdateSupplierDto>({
    id,
    fetchFn,
    updateFn: (id, dto) => api.suppliersControllerUpdate(id, dto),
    mapEntityToDto: mapSupplierToUpdateDto,
  });

  return {
    supplier,
    setSupplier,
    dto,
    setDto,
    loading,
    saving,
    setSaving,
    isDirty,
    loadSupplier,
    updateField,
    saveField,
    handleSave,
    taxPositions,
    availableTradingTerms,
    supplierGroups,
  };
}
