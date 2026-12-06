'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'react-hot-toast';
import * as api from '@herobm/sdk';
import { Button } from '@/components/shared/Button';
import DetailsLayout from '@/components/shared/DetailsLayout';
import EntityHeader from '@/components/shared/EntityHeader';
import BarcodeScannerCard from '@/components/shared/BarcodeScannerCard';
import type { BarcodeScannerSearchResult, BarcodeScannerFeedback } from '@/components/shared/BarcodeScannerCard';
import CustomerSelect, { Customer } from '@/components/shared/CustomerSelect';
import ProductQuickAddBar from '@/components/shared/ProductQuickAddBar';
import type { Product } from '@/components/shared/ProductSearchInput';
import { OrderLinesTable } from '@/components/shared/OrderLinesTable';
import OverrideDiscountLimitModal from '@/components/shared/OverrideDiscountLimitModal';
import { formatAmount } from '@/lib/currency';
import { reportError } from '@/lib/api';
import { useSettings } from '@/components/SettingsProvider';
import { useAuth } from '@/components/shared/AuthGate';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import {
  getErrorMessage,
  computeLinePrice,
  computeOrderTotals,
  resolveProductUnitPrice,
  resolveEffectiveDiscount,
  type DiscountRule,
  toFinancialDecimal,
  roundMoney,
  SALES_ORDER_STATE,
  CUSTOM_LINE_ID,
  LineType,
  getTaxLabel,
  DATA_SOURCE_CONTEXT,
  SYSTEM_WALK_IN_CUSTOMER_ID,
  SYSTEM_WALK_IN_CUSTOMER_NUMBER,
  SYSTEM_WALK_IN_CUSTOMER_NAME,
  SystemResource,
  hasPermission,
} from '@herobm/shared';

interface CounterProduct {
  productId: string;
  productNumber?: string;
  name?: string;
  description?: string;
  listPrice?: string | null;
  tradePrice?: string | null;
  priceLevel3?: string | null;
  priceLevel4?: string | null;
  productGroupId?: string | null;
  baseUom?: string | null;
  salesTaxCategoryId?: string | null;
}

interface CounterLineItem {
  key: number;
  lineType?: string;
  productId: string;
  productNumber: string;
  productDescription: string;
  quantity: string;
  pricePerUnit: string;
  discountPercentage: string;
  taxCategoryId: string;
  taxRate: number;
  unitOfMeasure: string;
  onHand?: number;
}

interface CompletedSaleDetails {
  orderId: string;
  orderNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  paymentId?: string;
  paymentNumber?: string;
  totalAmount: number;
  tenderType: string;
}

let lineCounter = 0;

export default function CounterSalesPage() {
  const t = useTranslations('counterSale');
  const tSales = useTranslations('salesOrders');
  const tCommon = useTranslations('common');
  useDocumentTitle(t('title'));
  const router = useRouter();
  const { baseCurrency } = useSettings();

  // State
  const { permissions } = useAuth();
  const canReadGl = hasPermission(permissions, SystemResource.GL, 'read');
  const canAccessFinancePayments =
    hasPermission(permissions, SystemResource.PAYMENTS, 'write') ||
    (canReadGl && hasPermission(permissions, SystemResource.PAYMENTS, 'read'));
  const [locations, setLocations] = useState<api.LocationResponseDto[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string>('');
  const [taxCategories, setTaxCategories] = useState<api.TaxCategoryResponseDto[]>([]);
  const [glSettings, setGlSettings] = useState<api.SettingsResponseDto | null>(null);
  const [defaultCustomerId, setDefaultCustomerId] = useState<string>('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerDiscountRules, setCustomerDiscountRules] = useState<DiscountRule[]>([]);
  const [orderNotes, setOrderNotes] = useState<string>('');

  const [lines, setLines] = useState<CounterLineItem[]>([]);
  const [insertAtLineNumber, setInsertAtLineNumber] = useState<number | null>(null);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<BarcodeScannerFeedback | null>(null);

  // Tender & Checkout State
  const [tenderType, setTenderType] = useState<'cash' | 'card' | 'account' | 'direct_deposit' | 'cheque'>('cash');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionStep, setSubmissionStep] = useState<string>('');

  // Completion Modal State
  const [completedSale, setCompletedSale] = useState<CompletedSaleDetails | null>(null);

  const isWalkIn = selectedCustomer?.customerNumber === 'WALK-IN' || selectedCustomer?.name === 'Walk-In Customer';

  // Resolve discount matrix rules whenever the selected customer changes
  useEffect(() => {
    const custId = selectedCustomer?.customerId;
    if (!custId || typeof api.discountMatrixControllerResolve !== 'function') {
      setCustomerDiscountRules([]);
      return;
    }
    let active = true;
    api.discountMatrixControllerResolve({
      customerId: custId,
      customerGroupId: selectedCustomer?.customerGroupId || undefined,
    })
      .then((res) => {
        if (active) {
          setCustomerDiscountRules(Array.isArray(res.data) ? (res.data as unknown as DiscountRule[]) : []);
        }
      })
      .catch(() => {
        if (active) setCustomerDiscountRules([]);
      });
    return () => {
      active = false;
    };
  }, [selectedCustomer?.customerId, selectedCustomer?.customerGroupId]);

  // Audio Beep generator for scanner feedback
  const playBeep = useCallback((success: boolean) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (success) {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } else {
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch {
      // Audio context might be restricted before user gesture
    }
  }, []);

  // Load locations, tax categories, and look for dedicated Cash/Walk-in customer account
  useEffect(() => {
    async function initData() {
      try {
        const [locRes, custRes, taxRes, glSettingsRes] = await Promise.all([
          api.inventoryControllerFindAllLocations(),
          api.customersControllerFindAll({ limit: 100 } as api.CustomersControllerFindAllParams),
          api.taxCategoriesControllerFindAll(),
          canReadGl
            ? api.glControllerGetSettings().catch(() => ({ data: null }))
            : Promise.resolve({ data: null }),
        ]);

        const locList = (Array.isArray(locRes.data) ? locRes.data : ((locRes.data as unknown as { data: api.LocationResponseDto[] })?.data || [])) as api.LocationResponseDto[];
        setLocations(locList);
        if (locList.length > 0) {
          setSelectedLocationId(locList[0].locationId);
        }

        const taxes = (Array.isArray(taxRes.data) ? taxRes.data : ((taxRes.data as unknown as { data: api.TaxCategoryResponseDto[] })?.data || [])) as api.TaxCategoryResponseDto[];
        setTaxCategories(taxes);

        const settingsData = (glSettingsRes.data || null) as api.SettingsResponseDto | null;
        setGlSettings(settingsData);

        const rawCust = custRes.data as unknown as { data?: Customer[] } | Customer[];
        const custList = (Array.isArray(rawCust) ? rawCust : rawCust?.data || []) as Customer[];

        // Look specifically for a designated Cash Sale customer or canonical Walk-In Customer
        const designatedCash = custList.find(
          (c) =>
            c.customerId === SYSTEM_WALK_IN_CUSTOMER_ID ||
            c.customerNumber?.toLowerCase() === 'walk-in' ||
            c.customerNumber?.toLowerCase() === 'cash' ||
            c.customerNumber?.toLowerCase() === 'walkin' ||
            c.name?.toLowerCase().includes('walk-in') ||
            c.name?.toLowerCase().includes('cash sale') ||
            c.name?.toLowerCase().includes('counter sale'),
        ) || null;

        const backingId = designatedCash?.customerId || SYSTEM_WALK_IN_CUSTOMER_ID;
        setDefaultCustomerId(backingId);

        // Initial default: Walk-In Customer selected
        setSelectedCustomer({
          customerId: backingId,
          customerNumber: designatedCash?.customerNumber || SYSTEM_WALK_IN_CUSTOMER_NUMBER,
          name: designatedCash?.name || SYSTEM_WALK_IN_CUSTOMER_NAME,
          customerDiscount: designatedCash?.customerDiscount || '0',
          currencyCode: designatedCash?.currencyCode || baseCurrency || 'AUD',
        });
      } catch (err) {
        toast.error('Failed to load initial counter data: ' + getErrorMessage(err));
      }
    }

    initData();
  }, [baseCurrency, canReadGl]);

  // Fetch stock on hand for a product at the selected location
  const fetchStockOnHand = useCallback(
    async (productId: string): Promise<number> => {
      if (!selectedLocationId || !productId || productId === CUSTOM_LINE_ID) return 0;
      try {
        const res = await api.inventoryControllerFindByProductIdsBulk({
          productIds: [productId],
          locationId: selectedLocationId,
        });
        const raw = res.data as unknown as { data?: Array<{ productId?: string; quantityOnHand?: string | number; quantityAvailable?: string | number }> } | Array<{ productId?: string; quantityOnHand?: string | number; quantityAvailable?: string | number }>;
        const items = Array.isArray(raw) ? raw : raw?.data || [];
        const match = items.find((i) => i.productId === productId);
        if (match) {
          const qty = parseFloat(String(match.quantityAvailable ?? match.quantityOnHand ?? 0));
          if (!isNaN(qty)) return qty;
        }

        // Fallback: Check location bins directly
        const loc = locations.find((l) => l.locationId === selectedLocationId);
        const locCode = loc?.code;
        const binsRes = await api.inventoryControllerFindBins({
          locationNo: locCode,
          hasStock: true,
          limit: 100,
        } as api.InventoryControllerFindBinsParams);
        const rawBins = binsRes.data as unknown as { data?: Array<{ productId?: string; actualQuantity?: string | number; baseQuantity?: number; isUnavailable?: boolean }> } | Array<{ productId?: string; actualQuantity?: string | number; baseQuantity?: number; isUnavailable?: boolean }>;
        const binRows = Array.isArray(rawBins) ? rawBins : rawBins?.data || [];
        const productBins = binRows.filter(
          (b) => b.productId === productId && b.isUnavailable !== true,
        );
        const sumBins = productBins.reduce(
          (sum, b) => sum + parseFloat(String(b.baseQuantity ?? b.actualQuantity ?? 0)),
          0,
        );
        return isNaN(sumBins) ? 0 : sumBins;
      } catch {
        // fallback: return 0 stock on hand if bin inventory query fails
        return 0;
      }
    },
    [locations, selectedLocationId],
  );

  // Add Product to line items (allows adding even with shortages, displaying standard warning)
  const handleAddProduct = useCallback(
    async (product: CounterProduct, quantity: string = '1', targetLineNumber?: number) => {
      playBeep(true);

      const onHand = await fetchStockOnHand(product.productId);
      const matrixDiscount = resolveEffectiveDiscount(customerDiscountRules, product.productGroupId ?? null);
      const fallbackDiscount = parseFloat(selectedCustomer?.customerDiscount || '0');
      const effectiveDiscount =
        parseFloat(matrixDiscount) > 0
          ? matrixDiscount
          : fallbackDiscount > 0
            ? String(fallbackDiscount)
            : '0';
      const basePrice = resolveProductUnitPrice(product, {
        mode: 'sales',
        priceScale: selectedCustomer?.priceScale,
      });
      const parsedQty = parseFloat(quantity || '1');
      const qtyToAdd = !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : 1;

      const defaultTaxCat = taxCategories.find((c) => (c.type === 'tax_applies' || parseFloat(c.rate || '0') > 0)) || taxCategories[0];
      const selectedTaxCat = taxCategories.find((c) => c.taxCategoryId === product.salesTaxCategoryId) || defaultTaxCat;
      const initialTaxRate = selectedTaxCat ? parseFloat(selectedTaxCat.rate || '0') : 0;

      setLines((prev) => {
        const existingIdx = targetLineNumber ? -1 : prev.findIndex((l) => l.productId === product.productId);
        if (existingIdx >= 0) {
          const updated = [...prev];
          const qtyVal = parseFloat(updated[existingIdx].quantity || '0');
          updated[existingIdx] = {
            ...updated[existingIdx],
            quantity: String(qtyVal + qtyToAdd),
            onHand,
          };
          return updated;
        }

        const newLine: CounterLineItem = {
          key: ++lineCounter,
          lineType: LineType.PRODUCT,
          productId: product.productId,
          productNumber: product.productNumber || '',
          productDescription: product.name || product.description || '',
          quantity: String(qtyToAdd),
          pricePerUnit: basePrice.toFixed(2),
          discountPercentage: effectiveDiscount,
          taxCategoryId: selectedTaxCat?.taxCategoryId || '',
          taxRate: initialTaxRate,
          unitOfMeasure: product.baseUom || 'EA',
          onHand,
        };
        if (targetLineNumber && targetLineNumber >= 1 && targetLineNumber <= prev.length) {
          const next = [...prev];
          next.splice(targetLineNumber - 1, 0, newLine);
          return next;
        }
        return [...prev, newLine];
      });

      setFeedback({
        type: 'success',
        message: `Added ${product.productNumber || product.name}`,
        detail: onHand > 0 ? `Stock on hand: ${onHand} ${product.baseUom || 'EA'}` : 'Shortage: 0 on hand (backorder)',
      });
    },
    [customerDiscountRules, fetchStockOnHand, playBeep, selectedCustomer, taxCategories],
  );

  // Direct Hardware Barcode Scan handler
  const handleDirectBarcodeScan = async (barcode: string) => {
    const query = barcode.trim();
    if (!query) return;

    setIsProcessing(true);
    setFeedback(null);

    try {
      const res = await api.productsControllerFindAll({ q: query, limit: 10 } as api.ProductsControllerFindAllParams);
      const raw = res.data as unknown as { data?: CounterProduct[] } | CounterProduct[];
      const list = (Array.isArray(raw) ? raw : raw?.data || []) as CounterProduct[];

      if (list.length === 1) {
        await handleAddProduct(list[0]);
      } else if (list.length > 1) {
        const exact = list.find(
          (p) => p.productNumber?.toLowerCase() === query.toLowerCase(),
        );
        if (exact) {
          await handleAddProduct(exact);
        } else {
          await handleAddProduct(list[0]);
        }
      } else {
        playBeep(false);
        setFeedback({
          type: 'error',
          message: `Product not found: "${query}"`,
          detail: 'Check barcode / SKU and scan again.',
        });
      }
    } catch (err) {
      playBeep(false);
      setFeedback({
        type: 'error',
        message: 'Scan failed',
        detail: getErrorMessage(err),
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Search-select handler for live typing autocomplete
  const handleSearchProducts = async (term: string): Promise<BarcodeScannerSearchResult<CounterProduct>[]> => {
    try {
      const res = await api.productsControllerFindAll({ q: term, limit: 8 } as api.ProductsControllerFindAllParams);
      const raw = res.data as unknown as { data?: CounterProduct[] } | CounterProduct[];
      const list = (Array.isArray(raw) ? raw : raw?.data || []) as CounterProduct[];

      return list.map((prod) => ({
        id: prod.productId,
        primaryText: prod.productNumber || prod.name || '',
        secondaryText: prod.name || prod.description || '',
        extraText: formatAmount(
          resolveProductUnitPrice(prod, { mode: 'sales', priceScale: selectedCustomer?.priceScale }),
          baseCurrency,
        ),
        data: prod,
      }));
    } catch {
      // failed to load search results
      return [];
    }
  };

  // Handle selection from live search-select dropdown
  const handleSelectProductResult = async (item: BarcodeScannerSearchResult<CounterProduct>) => {
    await handleAddProduct(item.data);
  };

  // Add Custom Line Item
  const addCustomLine = () => {
    const matrixDiscount = resolveEffectiveDiscount(customerDiscountRules, null);
    const fallbackDiscount = parseFloat(selectedCustomer?.customerDiscount || '0');
    const effectiveDiscount =
      parseFloat(matrixDiscount) > 0
        ? matrixDiscount
        : fallbackDiscount > 0
          ? String(fallbackDiscount)
          : '0';
    const defaultTaxCat = taxCategories.find((c) => (c.type === 'tax_applies' || parseFloat(c.rate || '0') > 0)) || taxCategories[0];
    const target = insertAtLineNumber;
    const newLine: CounterLineItem = {
      key: ++lineCounter,
      lineType: LineType.PRODUCT,
      productId: CUSTOM_LINE_ID,
      productNumber: '',
      productDescription: '',
      quantity: '1',
      pricePerUnit: '0.00',
      discountPercentage: effectiveDiscount,
      taxCategoryId: defaultTaxCat?.taxCategoryId || '',
      taxRate: defaultTaxCat ? parseFloat(defaultTaxCat.rate || '0') : 0,
      unitOfMeasure: 'EA',
    };
    setLines((prev) => {
      if (target && target >= 1 && target <= prev.length) {
        const next = [...prev];
        next.splice(target - 1, 0, newLine);
        return next;
      }
      return [...prev, newLine];
    });
    if (target !== null) setInsertAtLineNumber(null);
  };

  // Add Comment Line Item
  const addCommentLine = () => {
    const target = insertAtLineNumber;
    const newLine: CounterLineItem = {
      key: ++lineCounter,
      lineType: LineType.COMMENT,
      productId: '',
      productNumber: '',
      productDescription: '',
      quantity: '0',
      pricePerUnit: '0.00',
      discountPercentage: '0',
      taxCategoryId: '',
      taxRate: 0,
      unitOfMeasure: 'EA',
    };
    setLines((prev) => {
      if (target && target >= 1 && target <= prev.length) {
        const next = [...prev];
        next.splice(target - 1, 0, newLine);
        return next;
      }
      return [...prev, newLine];
    });
    if (target !== null) setInsertAtLineNumber(null);
  };

  const handleQuickAddProduct = async (product: Product, quantity: string) => {
    const target = insertAtLineNumber ?? undefined;
    await handleAddProduct(product as CounterProduct, quantity, target);
    if (target !== undefined) setInsertAtLineNumber(null);
  };

  const handleInsertAbove = (lineNum: number) => {
    setInsertAtLineNumber(lineNum);
    setFocusTrigger((prev) => prev + 1);
  };

  const reorderLines = (lineIds: string[]) => {
    setLines((prev) => {
      const byKey = new Map(prev.map((l) => [String(l.key), l]));
      const ordered: CounterLineItem[] = [];
      const seen = new Set<string>();
      for (const id of lineIds) {
        const item = byKey.get(id);
        if (item && !seen.has(id)) {
          seen.add(id);
          ordered.push(item);
        }
      }
      for (const item of prev) {
        if (!seen.has(String(item.key))) {
          ordered.push(item);
        }
      }
      return ordered;
    });
  };

  // Line item modifications
  const updateLine = (key: number, patch: Partial<CounterLineItem>) => {
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    );
  };

  const removeLine = (key: number) => {
    setLines((prev) => prev.filter((l) => l.key !== key));
  };

  // Calculate Totals using canonical shared computeLinePrice and computeOrderTotals
  const { subtotal, totalDiscount, totalTax, grandTotal } = useMemo(() => {
    let totalDiscountDec = toFinancialDecimal(0);
    const mappedLines: Array<{ amount: number; tax: number }> = [];

    for (const line of lines) {
      if (line.lineType === LineType.COMMENT) continue;
      const qtyDec = toFinancialDecimal(line.quantity);
      const priceDec = toFinancialDecimal(line.pricePerUnit);
      const discPct = toFinancialDecimal(line.discountPercentage).toNumber();
      const selectedCat = taxCategories.find((c) => c.taxCategoryId === line.taxCategoryId);
      const rate = selectedCat ? toFinancialDecimal(selectedCat.rate).toNumber() : (line.taxRate || 0);

      const pricing = computeLinePrice({
        quantity: qtyDec.toNumber(),
        pricePerUnit: priceDec.toNumber(),
        discountPercentage: discPct,
        taxRate: rate,
      });

      const lineGross = qtyDec.mul(priceDec);
      const lineDisc = lineGross.minus(pricing.amount);
      totalDiscountDec = totalDiscountDec.plus(lineDisc);

      mappedLines.push({
        amount: pricing.amount,
        tax: pricing.tax,
      });
    }

    const totals = computeOrderTotals(mappedLines);
    return {
      subtotal: totals.subtotal,
      totalDiscount: roundMoney(totalDiscountDec).toNumber(),
      totalTax: totals.totalTax,
      grandTotal: totals.totalAmount,
    };
  }, [lines, taxCategories]);

  // Handle Document PDF Generation & Printing
  const handlePrintPdf = useCallback(
    async (
      hookSlug: string,
      id: string,
      context: string,
      fallbackTitle: string,
    ) => {
      try {
        const response = await api.pdfTemplatesControllerRunHook(
          hookSlug,
          {},
          { id, context } as unknown as api.PdfTemplatesControllerRunHookParams,
        );
        const blob = new Blob([response.data as BlobPart], {
          type: 'application/pdf',
        });
        const url = window.URL.createObjectURL(blob);
        window.open(url, '_blank');
      } catch (err: unknown) {
        reportError(err, `CounterSale:print:${hookSlug}`);
        toast.error(`Failed to print ${fallbackTitle}: ` + getErrorMessage(err));
      }
    },
    [],
  );

  const [pendingDiscountOverride, setPendingDiscountOverride] = useState<{ message: string } | null>(null);

  // Execute 3-Step Counter Sale: Order -> OTC Fulfill -> Invoice -> (Payment)
  const executeCompleteSale = async (overrideReason?: string) => {
    if (!selectedCustomer?.customerId) {
      toast.error('Please select a customer.');
      return;
    }
    if (!selectedLocationId) {
      toast.error('Please select a counter fulfillment location.');
      return;
    }
    if (lines.length === 0) {
      toast.error('Please add at least one product line.');
      return;
    }
    if (glSettings !== null && tenderType === 'cash' && !(glSettings.defaultOtcCashAccountId || glSettings.defaultBankAccountId)) {
      toast.error(
        'Cannot process counter sale: Default OTC Cash Account (or Default Bank Account) is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
      );
      return;
    }
    if (glSettings !== null && tenderType === 'card' && !(glSettings.defaultOtcCardAccountId || glSettings.defaultBankAccountId)) {
      toast.error(
        'Cannot process counter sale: Default OTC Card / EFTPOS Account (or Default Bank Account) is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
      );
      return;
    }
    if (glSettings !== null && (tenderType === 'direct_deposit' || tenderType === 'cheque') && !(glSettings.defaultBankAccountId || glSettings.defaultOtcCardAccountId)) {
      toast.error(
        'Cannot process counter sale: Default Bank Account is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
      );
      return;
    }

    setIsSubmitting(true);
    setSubmissionStep('Creating sales order...');

    try {
      const finalNotes = orderNotes.trim()
        ? orderNotes.trim()
        : isWalkIn
        ? 'Over-the-counter point-of-sale transaction (Walk-In Customer)'
        : `Over-the-counter point-of-sale transaction (${selectedCustomer.name})`;

      const loc = locations.find((l) => l.locationId === selectedLocationId);
      const orderPayload: api.CreateOrderDto = {
        salesOrderId: crypto.randomUUID(),
        customerId: selectedCustomer.customerId,
        fulfillmentLocationId: selectedLocationId,
        notes: finalNotes,
        deliveryName: selectedCustomer.name || 'Walk-In Customer',
        deliveryAddressLine1: 'Over-the-counter collection',
        deliveryCity: loc?.name || 'Counter Pickup',
        lines: lines.map((l) => ({
          lineType: l.lineType as api.CreateOrderLineDtoLineType,
          productId: l.productId || (l.lineType === LineType.COMMENT ? undefined : CUSTOM_LINE_ID),
          productDescription: l.productDescription,
          quantity: l.lineType === LineType.COMMENT ? '0' : l.quantity,
          pricePerUnit: l.lineType === LineType.COMMENT ? '0' : l.pricePerUnit,
          discountPercentage: l.discountPercentage,
          taxCategoryId: l.taxCategoryId || undefined,
          unitOfMeasure: l.unitOfMeasure,
          fulfillmentLocationId: selectedLocationId,
        })),
        ...(overrideReason ? { discountOverrideReason: overrideReason } : {}),
      };

      let createOrderRes;
      try {
        createOrderRes = await api.ordersControllerCreate(orderPayload);
      } catch (createErr) {
        const msg = createErr instanceof Error ? createErr.message : String(createErr);
        const body = (createErr as { body?: { errorCode?: string } } | null)?.body;
        const canOverrideDiscount = hasPermission(permissions, SystemResource.SETTINGS, 'write');
        const isLimitExceeded =
          body?.errorCode === 'DISCOUNT_LIMIT_EXCEEDED' ||
          msg.includes('exceeds maximum allowed discount');
        if (canOverrideDiscount && !overrideReason && isLimitExceeded) {
          setPendingDiscountOverride({ message: msg });
          return;
        }
        throw createErr;
      }
      const createdOrder = createOrderRes.data as unknown as { salesOrderId?: string; id?: string; orderNumber: string };
      const orderId = (createdOrder.salesOrderId || createdOrder.id) as string;
      const orderNumber = createdOrder.orderNumber;

      // Transition Order: Draft -> Quoted -> Confirmed
      setSubmissionStep('Confirming order...');
      await api.ordersControllerChangeState(orderId, {
        stateCode: SALES_ORDER_STATE.QUOTED,
      } as api.ChangeOrderStateDto);

      await api.ordersControllerChangeState(orderId, {
        stateCode: SALES_ORDER_STATE.CONFIRMED,
        discrepanciesAcknowledged: true,
      } as api.ChangeOrderStateDto);

      // --- STEP 2: OVER-THE-COUNTER FULFILLMENT ---
      setSubmissionStep('Fulfilling stock over the counter...');
      await api.ordersControllerFulfillDirectOrder(orderId, {
        notes: 'Over-the-counter direct handover',
        allowPartialFulfillment: true,
      } as unknown as api.FulfillDirectOrderDto);

      // --- STEP 3: CREATE INVOICE ---
      setSubmissionStep('Generating tax invoice...');
      const invoiceRes = await api.salesInvoiceControllerCreateSalesInvoice(orderId, {});
      const createdInvoice = invoiceRes.data as unknown as { invoiceId?: string; id?: string; invoiceNumber: string };
      const invoiceId = (createdInvoice.invoiceId || createdInvoice.id) as string;
      const invoiceNumber = createdInvoice.invoiceNumber;

      // --- STEP 4: RECORD PAYMENT (IF TENDERED) ---
      let paymentId: string | undefined;
      let paymentNumber: string | undefined;
      let paymentFailed = false;
      if (
        tenderType === 'cash' ||
        tenderType === 'card' ||
        tenderType === 'direct_deposit' ||
        tenderType === 'cheque'
      ) {
        setSubmissionStep('Recording payment...');
        try {
          const modeOfPaymentMap: Record<string, 'Cash' | 'Credit Card' | 'EFT' | 'Cheque'> = {
            cash: 'Cash',
            card: 'Credit Card',
            direct_deposit: 'EFT',
            cheque: 'Cheque',
          };

          const newPaymentId = crypto.randomUUID();
          const paymentPayload = {
            paymentId: newPaymentId,
            partyId: selectedCustomer.customerId,
            paymentDate: new Date().toISOString(),
            modeOfPayment: modeOfPaymentMap[tenderType] || 'Cash',
            totalAmount: parseFloat(grandTotal.toFixed(2)),
            currencyCode: baseCurrency || 'AUD',
            referenceNumber: `OTC-${orderNumber}`,
            submitImmediately: tenderType !== 'cheque',
            allocations: [
              {
                referenceType: 'sales_invoice',
                referenceId: invoiceId,
                allocatedAmount: parseFloat(grandTotal.toFixed(2)),
              },
            ],
          };

          const paymentRes = await api.paymentsControllerCreateCustomerReceipt(
            paymentPayload as unknown as api.CreateCustomerReceiptDto,
          );
          const pmtData = paymentRes.data as unknown as { paymentId?: string; paymentNumber?: string };
          paymentId = pmtData?.paymentId || newPaymentId;
          paymentNumber = pmtData?.paymentNumber;
        } catch (pmtErr) {
          paymentFailed = true;
          reportError(pmtErr, 'CounterSale:recordPayment');
          toast.error('Payment recording failed: ' + getErrorMessage(pmtErr));
        }
      }

      if (!paymentFailed) {
        toast.success(`Counter sale ${orderNumber} completed successfully!`);
      }

      setCompletedSale({
        orderId,
        orderNumber,
        invoiceId,
        invoiceNumber,
        paymentId,
        paymentNumber,
        totalAmount: grandTotal,
        tenderType,
      });
    } catch (err) {
      toast.error('Counter Sale failed: ' + getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
      setSubmissionStep('');
    }
  };

  // Reset Station for New Sale
  const handleResetForNewSale = () => {
    setLines([]);
    setOrderNotes('');
    setTenderType('cash');
    setFeedback(null);
    setCompletedSale(null);
    setSelectedCustomer({
      customerId: defaultCustomerId || SYSTEM_WALK_IN_CUSTOMER_ID,
      customerNumber: SYSTEM_WALK_IN_CUSTOMER_NUMBER,
      name: SYSTEM_WALK_IN_CUSTOMER_NAME,
      customerDiscount: '0',
    });
  };



  return (
    <DetailsLayout
      showPrint={false}
      header={
        <EntityHeader
          title={t('title')}
          isSaving={isSubmitting}
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 mr-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t('fulfillmentLocation')}:
                </span>
                <select
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="px-3 py-1.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] min-w-[180px]"
                >
                  {locations.map((loc) => (
                    <option key={loc.locationId} value={loc.locationId}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleResetForNewSale}
                disabled={isSubmitting}
              >
                {tCommon('buttons.clear')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => executeCompleteSale()}
                disabled={isSubmitting || lines.length === 0 || !selectedCustomer}
                className="font-bold"
              >
                {isSubmitting ? (
                  <>
                    <span className="loading loading-spinner loading-xs mr-1.5" />
                    {submissionStep || t('tender.processing')}
                  </>
                ) : (
                  t('tender.completeSale')
                )}
              </Button>
            </div>
          }
        />
      }
    >
      <div className="flex flex-col gap-3">
        {/* Customer & Notes Selection Card */}
        <div className="card">
          <h3 className="section-heading">
            <span className="material-symbols-outlined">receipt_long</span>
            {tSales('orderDetails')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t('customer')}
              </label>
              <CustomerSelect
                value={selectedCustomer?.customerId || null}
                initialSearchTerm={
                  selectedCustomer?.name === 'Walk-In Customer'
                    ? 'Walk-In Customer'
                    : selectedCustomer
                    ? `${selectedCustomer.customerNumber} — ${selectedCustomer.name}`
                    : 'Walk-In Customer'
                }
                onChange={(cust) => setSelectedCustomer(cust)}
                allowWalkIn
                walkInCustomerId={defaultCustomerId}
                placeholder={t('selectCustomer')}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                {t('notes')}
              </label>
              <input
                type="text"
                className="input w-full"
                placeholder={t('notesPlaceholder')}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Barcode Scanner Card */}
        <BarcodeScannerCard<CounterProduct>
          placeholder={t('scanPlaceholder')}
          isProcessing={isProcessing}
          feedback={feedback}
          onScan={handleDirectBarcodeScan}
          onSearch={handleSearchProducts}
          onSelectResult={handleSelectProductResult}
        />

        {/* Standard Order Lines Card */}
        <div className="card">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
            <h3 className="section-heading !mb-0 shrink-0">
              {/* eslint-disable-next-line i18next/no-literal-string -- Material UI Icon */}
              <span className="material-symbols-outlined">list</span>
              {tSales('tabs.lines')}
            </h3>
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-start lg:justify-end">
              <div className="flex-1 min-w-[260px] max-w-md">
                <ProductQuickAddBar
                  onAdd={handleQuickAddProduct}
                  placeholder={tSales('placeholders.searchProduct')}
                  className="w-full"
                  fulfillmentLocationId={selectedLocationId || undefined}
                  disabled={isSubmitting}
                  enableShortcut={true}
                  insertAtLineNumber={insertAtLineNumber}
                  onCancelInsert={() => setInsertAtLineNumber(null)}
                  focusTrigger={focusTrigger}
                />
              </div>
              <Button
                variant="secondary"
                size="icon"
                icon="playlist_add"
                iconClassName="text-[18px]"
                onClick={addCustomLine}
                title={tSales('buttons.customLine')}
                aria-label={tSales('buttons.customLine')}
              />
              <Button
                variant="secondary"
                size="icon"
                icon="add_comment"
                iconClassName="text-[18px]"
                onClick={addCommentLine}
                title={tSales('buttons.commentLine')}
                aria-label={tSales('buttons.commentLine')}
              />
              {lines.length > 0 && (
                <Button
                  variant="secondary"
                  size="icon"
                  icon="delete_sweep"
                  iconClassName="text-[18px]"
                  onClick={() => {
                    setLines([]);
                    setInsertAtLineNumber(null);
                  }}
                  className="text-red-600 hover:text-red-700 ml-1"
                  title="Clear All"
                  aria-label="Clear All"
                />
              )}
            </div>
          </div>

          <OrderLinesTable<CounterLineItem>
            lines={lines}
            currencyCode={baseCurrency}
            taxCategories={taxCategories as unknown as import('@/components/shared/OrderLinesTable').TaxCategory[]}
            mode="counter"
            isEditable={true}
            subtotal={subtotal}
            totalDiscount={totalDiscount}
            totalTax={totalTax}
            grandTotal={grandTotal}
            onUpdateLine={(key: string | number, field: string, val: unknown) => updateLine(Number(key), { [field]: val })}
            onUpdateLineFields={(key: string | number, fields: Record<string, unknown>) => updateLine(Number(key), fields)}
            onRemoveLine={(key: string | number) => removeLine(Number(key))}
            onReorderLines={reorderLines}
            insertAtLineNumber={insertAtLineNumber}
            onInsertAbove={handleInsertAbove}
          />
        </div>

        {/* Payment Method Card */}
        <div className="card">
          <label className="block text-xs font-medium mb-2 text-[var(--text-muted)]">
            {t('tender.paymentMethod')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={tenderType === 'cash' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTenderType('cash')}
              className="flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">attach_money</span>
              {t('tender.cash')}
            </Button>

            <Button
              variant={tenderType === 'card' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTenderType('card')}
              className="flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">credit_card</span>
              {t('tender.card')}
            </Button>

            <Button
              variant={tenderType === 'account' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTenderType('account')}
              disabled={isWalkIn}
              className={`flex items-center gap-1 ${
                isWalkIn ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">account_balance</span>
              {t('tender.chargeToAccount')}
            </Button>

            <Button
              variant={tenderType === 'direct_deposit' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTenderType('direct_deposit')}
              className="flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">account_balance_wallet</span>
              {t('tender.directDeposit')}
            </Button>

            <Button
              variant={tenderType === 'cheque' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTenderType('cheque')}
              className="flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">receipt_long</span>
              {t('tender.cheque')}
            </Button>
          </div>
          {tenderType === 'cheque' && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {t('tender.chequeDraftNotice')}
            </p>
          )}
        </div>
      </div>

      {/* Completion & Receipt Modal (Flat, Clean, No Shadows) */}
      {completedSale && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="relative bg-[var(--bg-card)] w-full max-w-lg rounded-2xl border border-[var(--border)] p-6 flex flex-col gap-5">
            {/* Close Cross Button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleResetForNewSale}
              className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="Close modal"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </Button>

            <div className="flex items-center gap-3 border-b border-[var(--border)] pb-4 pr-8">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[32px]">check_circle</span>
              </div>
              <div>
                <h3 className="text-xl font-bold text-[var(--text-primary)]">
                  {t('receiptModal.title')}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  All inventory deducted, invoice generated, and accounts balanced.
                </p>
              </div>
            </div>

            {/* Entity Details (No grey background, direct links & icon-based print buttons) */}
            <div className="space-y-3 py-1 font-mono text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)] font-sans text-xs">
                  {t('receiptModal.orderNumber')}:
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/sales-orders/${completedSale.orderId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[var(--accent)] hover:underline"
                  >
                    {completedSale.orderNumber}
                  </Link>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      handlePrintPdf(
                        'sales-order-confirmation',
                        completedSale.orderId,
                        DATA_SOURCE_CONTEXT.SALES_ORDER,
                        'Sales Order',
                      )
                    }
                    className="p-1 h-7 w-7"
                    title="Print Sales Order"
                    aria-label="Print Sales Order"
                  >
                    <span className="material-symbols-outlined text-[16px]">print</span>
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)] font-sans text-xs">
                  {t('receiptModal.invoiceNumber')}:
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/sales-invoices/${completedSale.invoiceId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
                  >
                    {completedSale.invoiceNumber}
                  </Link>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      handlePrintPdf(
                        'sales-invoice',
                        completedSale.invoiceId,
                        DATA_SOURCE_CONTEXT.SALES_INVOICE,
                        'Tax Invoice',
                      )
                    }
                    className="p-1 h-7 w-7"
                    title="Print Tax Invoice"
                    aria-label="Print Tax Invoice"
                  >
                    <span className="material-symbols-outlined text-[16px]">print</span>
                  </Button>
                </div>
              </div>

              {completedSale.paymentId && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[var(--text-muted)] font-sans text-xs">
                    {t('receiptModal.paymentReference')}:
                  </span>
                  <div className="flex items-center gap-2">
                    {canAccessFinancePayments ? (
                      <Link
                        href={`/payments?payment=${completedSale.paymentId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
                      >
                        {completedSale.paymentNumber || t('receiptModal.paymentReference')}
                      </Link>
                    ) : (
                      <span className="font-bold text-[var(--text-primary)]">
                        {completedSale.paymentNumber || t('receiptModal.paymentReference')}
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        handlePrintPdf(
                          'customer-payment-receipt',
                          completedSale.paymentId!,
                          DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
                          'Payment Receipt',
                        )
                      }
                      className="p-1 h-7 w-7"
                      title="Print Payment Receipt"
                      aria-label="Print Payment Receipt"
                    >
                      <span className="material-symbols-outlined text-[16px]">print</span>
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
                <span className="text-[var(--text-muted)] font-sans text-xs">
                  {completedSale.tenderType === 'account'
                    ? t('tender.chargeToAccount')
                    : t('receiptModal.amountPaid')}
                  :
                </span>
                <span className="font-bold text-[var(--text-primary)] text-base">
                  {formatAmount(completedSale.totalAmount, baseCurrency)}
                </span>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="pt-2">
              <Button
                variant="primary"
                onClick={handleResetForNewSale}
                className="w-full py-3 font-bold text-sm flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px]">add_circle</span>
                {t('receiptModal.newSale')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <OverrideDiscountLimitModal
        isOpen={Boolean(pendingDiscountOverride)}
        violationMessage={pendingDiscountOverride?.message}
        onClose={() => setPendingDiscountOverride(null)}
        onConfirm={async (reason) => {
          setPendingDiscountOverride(null);
          await executeCompleteSale(reason);
        }}
      />
    </DetailsLayout>
  );
}
