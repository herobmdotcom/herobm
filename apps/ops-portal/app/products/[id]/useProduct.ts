import { useState, useEffect } from 'react';
import * as api from '@herobm/sdk';
import { toast } from 'react-hot-toast';
import { useTranslations } from 'next-intl';
import { getErrorMessage, PRODUCT_STATE } from '@herobm/shared';
import { useAutoSaveEntity } from '@/hooks/useAutoSaveEntity';
import { reportError } from '@/lib/api';

function mapProductToUpdateDto(e: api.ProductResponseDto): Required<Partial<api.ProductResponseDto>> {
  return {
    metadata: (e.metadata ?? undefined) as api.ProductResponseDtoMetadata,
    productNumber: e.productNumber,
    name: e.name,
    productType: e.productType,
    structureType: e.structureType,
    barcode: e.barcode ?? undefined,
    listPrice: e.listPrice,
    standardCost: e.standardCost,
    tradePrice: e.tradePrice ?? undefined,
    priceLevel3: e.priceLevel3 ?? undefined,
    priceLevel4: e.priceLevel4 ?? undefined,
    purchaseTaxCategoryId: e.purchaseTaxCategoryId ?? undefined,
    salesTaxCategoryId: e.salesTaxCategoryId ?? undefined,
    externalTaxCode: e.externalTaxCode ?? undefined,
    alternateProductNumber: e.alternateProductNumber ?? undefined,
    imagePath: e.imagePath ?? undefined,
    productGroupId: e.productGroupId ?? undefined,
    notes: e.notes ?? undefined,
    stateCode: e.stateCode ?? undefined,
    baseUom: e.baseUom,
    weight: e.weight ?? undefined,
    alternateInvoiceDescription: (e as api.ProductResponseDto & { alternateInvoiceDescription?: string | null }).alternateInvoiceDescription ?? undefined,
    boxQuantity: (e as api.ProductResponseDto & { boxQuantity?: string | null }).boxQuantity ?? undefined,
    defaultSalesUomId: e.defaultSalesUomId ?? undefined,
    defaultPurchaseUomId: e.defaultPurchaseUomId ?? undefined,
  } as unknown as Required<Partial<api.ProductResponseDto>>;
}

export function useProduct(id: string) {
  const t = useTranslations();
  const [taxCategories, setTaxCategories] = useState<api.TaxCategoryResponseDto[]>([]);
  const [productGroups, setProductGroups] = useState<api.ProductGroupResponseDto[]>([]);
  const [uomDictionary, setUomDictionary] = useState<api.UomResponseDto[]>([]);
  const [productMetadataSchema, setProductMetadataSchema] = useState<Record<string, unknown> | null>(null);
  
  const fetchFn = async (id: string) => {
    return api.productsControllerFindOne(id);
  };

  const {
    entity: product,
    setEntity: setProduct,
    dto,
    setDto,
    loading,
    saving,
    setSaving,
    isDirty,
    loadEntity: loadProduct,
    updateField,
    saveField,
    handleSave,
  } = useAutoSaveEntity<api.ProductResponseDto, Partial<api.ProductResponseDto>>({
    id,
    fetchFn,
    updateFn: (id, dto) => api.productsControllerUpdate(id, dto as api.UpdateProductDto),
    mapEntityToDto: mapProductToUpdateDto,
  });

  useEffect(() => {
    api.taxCategoriesControllerFindAll()
      .then((res) => setTaxCategories(res.data))
      .catch((err) => toast.error('Failed to load tax categories: ' + getErrorMessage(err)));
    api.productGroupsControllerFindAll()
      .then((res: unknown) => setProductGroups((res as { data: unknown[] }).data as unknown as api.ProductGroupResponseDto[]))
      .catch((err) => toast.error('Failed to load product groups: ' + getErrorMessage(err)));
    api.uomDictionaryControllerFindAll()
      .then((res) => setUomDictionary(res.data))
      .catch((err) => toast.error('Failed to load UOM dictionary: ' + getErrorMessage(err)));
    api.productsControllerGetSettings()
      .then((res) => {
        if (res.data?.productMetadataSchema) {
          setProductMetadataSchema(res.data.productMetadataSchema as Record<string, unknown>);
        }
      })
      .catch((err) => {
        reportError(err, 'useProduct:getSettings');
      });
  }, []);

  const archiveProduct = async () => {
    if (!product || saving) return;
    if (!window.confirm(t('confirm.archiveOrder'))) return;
    setSaving(true);
    try {
      await api.productsControllerArchive(id);
      await loadProduct();
      toast.success(t('toast.productUpdated'));
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const unarchiveProduct = async () => {
    if (!product || saving) return;
    setSaving(true);
    try {
      await api.productsControllerUnarchive(id);
      await loadProduct();
      toast.success(t('toast.productUpdated'));
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return {
    product,
    setProduct,
    dto,
    setDto,
    loading,
    saving,
    setSaving,
    isDirty,
    loadProduct,
    updateField,
    saveField,
    handleSave,
    taxCategories,
    productGroups,
    uomDictionary,
    productMetadataSchema,
    archiveProduct,
    unarchiveProduct,
  };
}
