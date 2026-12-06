'use client';

import { useState, useEffect, useCallback } from 'react';
import * as api from '@herobm/sdk';
import { toast } from 'react-hot-toast';
import { useTranslations } from 'next-intl';
import { getErrorMessage } from '@herobm/shared';
import SlideOver from './SlideOver';
import { InlineSettingsTable, InlineTableColumn } from './InlineSettingsTable';

interface ProductGroup {
  productGroupId: string;
  groupCode: string;
  name: string;
}

interface DiscountRule {
  discountMatrixId: string;
  customerGroupId: string | null;
  customerId: string | null;
  productGroupId: string | null;
  discountPercentage: string | null;
  maxDiscountPercentage: string | null;
}

interface DiscountMatrixSlideOverProps {
  open: boolean;
  onClose: () => void;
  ownerLabel: string;
  customerGroupId?: string;
  customerId?: string;
}

export default function DiscountMatrixSlideOver({
  open,
  onClose,
  ownerLabel,
  customerGroupId,
  customerId,
}: DiscountMatrixSlideOverProps) {
  const t = useTranslations('admin.discountMatrix');
  const tCommon = useTranslations('common');

  const [rules, setRules] = useState<DiscountRule[]>([]);
  const [productGroups, setProductGroups] = useState<ProductGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [baseDefault, setBaseDefault] = useState('');
  const [baseMax, setBaseMax] = useState('');

  const ownerId = customerGroupId || customerId || '';

  const loadData = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true);
    try {
      const [rulesRes, pgRes] = await Promise.all([
        api.discountMatrixControllerList({
          ...(customerGroupId ? { customerGroupId } : {}),
          ...(customerId ? { customerId } : {}),
        }),
        api.productGroupsControllerFindAll(),
      ]);
      const loadedRules = (rulesRes.data || []) as unknown as DiscountRule[];
      setRules(loadedRules);
      const wc = loadedRules.find((r) => r.productGroupId === null);
      setBaseDefault(wc?.discountPercentage ?? '');
      setBaseMax(wc?.maxDiscountPercentage ?? '');
      setProductGroups(pgRes.data as unknown as ProductGroup[]);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [ownerId, customerGroupId, customerId]);

  useEffect(() => {
    if (open) loadData();
  }, [open, loadData]);

  // The wildcard rule (product_group = null)
  const wildcardRule = rules.find((r) => r.productGroupId === null);
  // Product-group-specific rules
  const specificRules = rules.filter((r) => r.productGroupId !== null);

  // Product groups that don't yet have a rule
  const availableProductGroups = productGroups.filter(
    (pg) => !specificRules.some((r) => r.productGroupId === pg.productGroupId),
  );

  const handleSaveWildcard = async (nextDefault: string, nextMax: string) => {
    const cleanDefault = nextDefault.trim() === '' ? null : nextDefault.trim();
    const cleanMax = nextMax.trim() === '' ? null : nextMax.trim();
    try {
      if (cleanDefault === null && cleanMax === null) {
        if (wildcardRule) {
          await api.discountMatrixControllerDelete(wildcardRule.discountMatrixId);
          toast.success(t('toasts.deleted'));
          loadData();
        }
        return;
      }
      if (wildcardRule) {
        await api.discountMatrixControllerUpdate(wildcardRule.discountMatrixId, {
          discountPercentage: cleanDefault,
          maxDiscountPercentage: cleanMax,
        });
      } else {
        await api.discountMatrixControllerCreate({
          ...(customerGroupId ? { customerGroupId } : {}),
          ...(customerId ? { customerId } : {}),
          discountPercentage: cleanDefault,
          maxDiscountPercentage: cleanMax,
        });
      }
      toast.success(t('toasts.saved'));
      loadData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleSaveSettingsTable = async (row: DiscountRule, isNew: boolean) => {
    const cleanDefault =
      row.discountPercentage != null && String(row.discountPercentage).trim() !== ''
        ? String(row.discountPercentage).trim()
        : null;
    const cleanMax =
      row.maxDiscountPercentage != null && String(row.maxDiscountPercentage).trim() !== ''
        ? String(row.maxDiscountPercentage).trim()
        : null;
    try {
      if (isNew) {
        if (!row.productGroupId) throw new Error(t('selectProductGroup'));
        await api.discountMatrixControllerCreate({
          ...(customerGroupId ? { customerGroupId } : {}),
          ...(customerId ? { customerId } : {}),
          productGroupId: row.productGroupId,
          discountPercentage: cleanDefault,
          maxDiscountPercentage: cleanMax,
        });
      } else {
        await api.discountMatrixControllerUpdate(row.discountMatrixId, {
          discountPercentage: cleanDefault,
          maxDiscountPercentage: cleanMax,
        });
      }
      toast.success(t('toasts.saved'));
      loadData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
      throw err;
    }
  };

  const handleDeleteSettingsTable = async (row: DiscountRule) => {
    try {
      await api.discountMatrixControllerDelete(row.discountMatrixId);
      toast.success(t('toasts.deleted'));
      loadData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
      throw err;
    }
  };

  const specificRuleColumns: InlineTableColumn<DiscountRule>[] = [
    {
      key: 'productGroupId',
      title: t('productGroup'),
      type: 'custom',
      render: (row, isEditing, onChange) => {
        const isNew = !row.discountMatrixId;
        const currentPg = productGroups.find((p) => p.productGroupId === row.productGroupId);

        if (isEditing && isNew) {
          return (
            <select
              className="input w-full"
              value={row.productGroupId || ''}
              onChange={(e) => onChange?.(e.target.value)}
            >
              <option value="">{t('selectProductGroup')}</option>
              {availableProductGroups.map((pg) => (
                <option key={pg.productGroupId} value={pg.productGroupId}>
                  {pg.groupCode} — {pg.name}
                </option>
              ))}
            </select>
          );
        }
        return currentPg ? `${currentPg.groupCode} — ${currentPg.name}` : row.productGroupId;
      },
    },
    {
      key: 'discountPercentage',
      title: t('discountPercent'),
      type: 'custom',
      width: 110,
      render: (row, isEditing, onChange) => {
        if (isEditing) {
          return (
            <div className="relative">
              <input
                className="input w-full pr-6"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={row.discountPercentage ?? ''}
                onChange={(e) => onChange?.(e.target.value)}
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-500">%</span>
            </div>
          );
        }
        return row.discountPercentage != null ? `${row.discountPercentage}%` : '—';
      },
    },
    {
      key: 'maxDiscountPercentage',
      title: t('maxDiscountPercent'),
      type: 'custom',
      width: 110,
      render: (row, isEditing, onChange) => {
        if (isEditing) {
          return (
            <div className="relative">
              <input
                className="input w-full pr-6"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={row.maxDiscountPercentage ?? ''}
                onChange={(e) => onChange?.(e.target.value)}
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-500">%</span>
            </div>
          );
        }
        return row.maxDiscountPercentage != null ? `${row.maxDiscountPercentage}%` : '—';
      },
    },
  ];

  return (
    <SlideOver
      isOpen={open}
      onClose={onClose}
      title={t('title')}
      subtitle={ownerLabel}
    >
      <div className="flex flex-col gap-6">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">
            {tCommon('loading')}
          </p>
        ) : (
          <>
            {/* Wildcard (Base) Default & Max Discount */}
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">
                    {t('baseDiscount')}
                  </label>
                  <div className="relative">
                    <input
                      className="input pr-6 w-full"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={baseDefault}
                      onChange={(e) => setBaseDefault(e.target.value)}
                      onBlur={() => handleSaveWildcard(baseDefault, baseMax)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveWildcard(baseDefault, baseMax);
                      }}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-500">%</span>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">
                    {t('baseMaxDiscount')}
                  </label>
                  <div className="relative">
                    <input
                      className="input pr-6 w-full"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={baseMax}
                      onChange={(e) => setBaseMax(e.target.value)}
                      onBlur={() => handleSaveWildcard(baseDefault, baseMax)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveWildcard(baseDefault, baseMax);
                      }}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-500">%</span>
                  </div>
                </div>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{t('baseDiscountHint')}</p>
            </div>

            {/* Product Group Rules */}
            <div>
              <label className="block text-sm font-medium mb-1.5 text-[var(--text-muted)]">
                {t('productGroupRules')}
              </label>

              <InlineSettingsTable
                columns={specificRuleColumns}
                data={specificRules}
                rowKey={(r) => r.discountMatrixId}
                onSave={handleSaveSettingsTable}
                onDelete={handleDeleteSettingsTable}
                onAdd={() => ({
                  discountMatrixId: '',
                  customerGroupId: customerGroupId || null,
                  customerId: customerId || null,
                  productGroupId: null,
                  discountPercentage: null,
                  maxDiscountPercentage: null,
                })}
                addLabel={tCommon('add')}
                emptyLabel={t('noProductGroupRules')}
              />
            </div>
          </>
        )}
      </div>
    </SlideOver>
  );
}
