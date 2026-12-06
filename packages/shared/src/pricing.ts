/**
 * Centralised line-pricing logic.
 *
 * Every place in the system that needs to price an order/invoice line
 * MUST call this function rather than reimplementing the formula.
 */

import { Decimal } from 'decimal.js';

// Canonical Decimal configuration for financial operations
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 28,
});

/**
 * Safely converts an input into a high-precision Decimal, defaulting to 0 for null/undefined/NaN.
 */
export function toFinancialDecimal(
  value: Decimal | number | string | null | undefined,
): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  if (value instanceof Decimal) {
    return value.isNaN() ? new Decimal(0) : value;
  }
  try {
    const d = new Decimal(value);
    return d.isNaN() ? new Decimal(0) : d;
  } catch {
    return new Decimal(0);
  }
}

export const toDecimal = toFinancialDecimal;

/**
 * Rounds a financial amount to specified decimals using Decimal.ROUND_HALF_UP (PostgreSQL numeric ROUND parity).
 */
export function roundMoney(
  value: Decimal | number | string | null | undefined,
  decimals = 2,
): Decimal {
  return toFinancialDecimal(value).toDecimalPlaces(
    decimals,
    Decimal.ROUND_HALF_UP,
  );
}

export function roundCurrency(
  value: Decimal | number | string | null | undefined,
  decimals = 2,
): number {
  return roundMoney(value, decimals).toNumber();
}

export function eqMoney(
  a: Decimal | number | string | null | undefined,
  b: Decimal | number | string | null | undefined,
  decimals = 2,
): boolean {
  return roundMoney(a, decimals).equals(roundMoney(b, decimals));
}

/**
 * Rounds an exchange rate or unit cost to specified decimals (default 8).
 */
export function roundRate(
  value: Decimal | number | string | null | undefined,
  decimals = 8,
): Decimal {
  return toFinancialDecimal(value).toDecimalPlaces(
    decimals,
    Decimal.ROUND_HALF_UP,
  );
}

/**
 * Formats a monetary value to a canonical string with exact fixed decimal places.
 */
export function formatMoneyString(
  value: Decimal | number | string | null | undefined,
  decimals = 2,
): string {
  return roundMoney(value, decimals).toFixed(decimals);
}

export type DiscountCombinationMode = 'compounded' | 'additive';

export interface CompoundDiscountResult {
  /** Effective total discount percentage applied */
  effectiveDiscountPercentage: number;
  /** Final discounted unit price */
  discountedUnitPrice: number;
  /** Total discount amount per unit */
  discountAmountPerUnit: number;
}

/**
 * Calculates chained multi-tier discounts (e.g. tier discount + group discount + promo discount)
 * using single-stage Decimal precision before final rounding, preventing multi-stage precision loss.
 */
export function calculateCompoundDiscount(
  basePrice: Decimal | number | string,
  discounts: (number | string | Decimal | null | undefined)[],
  mode: DiscountCombinationMode = 'compounded',
): CompoundDiscountResult {
  const basePriceDec = toFinancialDecimal(basePrice);
  if (basePriceDec.lte(0) || !discounts || discounts.length === 0) {
    return {
      effectiveDiscountPercentage: 0,
      discountedUnitPrice: basePriceDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      discountAmountPerUnit: 0,
    };
  }

  const validDiscounts = discounts
    .map((d) => toFinancialDecimal(d))
    .filter((d) => d.gt(0));

  if (validDiscounts.length === 0) {
    return {
      effectiveDiscountPercentage: 0,
      discountedUnitPrice: basePriceDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      discountAmountPerUnit: 0,
    };
  }

  let effectiveMultiplierDec: Decimal;

  if (mode === 'additive') {
    const totalPercentageDec = validDiscounts.reduce(
      (sum, d) => sum.plus(d),
      new Decimal(0),
    );
    const clampedPercentage = Decimal.min(100, Decimal.max(0, totalPercentageDec));
    effectiveMultiplierDec = new Decimal(1).minus(clampedPercentage.div(100));
  } else {
    // Compounded mode: product of (1 - d_i/100)
    effectiveMultiplierDec = validDiscounts.reduce(
      (mult, d) => {
        const clamped = Decimal.min(100, Decimal.max(0, d));
        return mult.mul(new Decimal(1).minus(clamped.div(100)));
      },
      new Decimal(1),
    );
  }

  const effectiveDiscountPercentage = new Decimal(1)
    .minus(effectiveMultiplierDec)
    .mul(100)
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
    .toNumber();

  const discountedUnitPriceDec = basePriceDec
    .mul(effectiveMultiplierDec)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const discountAmountPerUnitDec = basePriceDec
    .minus(discountedUnitPriceDec)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    effectiveDiscountPercentage,
    discountedUnitPrice: discountedUnitPriceDec.toNumber(),
    discountAmountPerUnit: discountAmountPerUnitDec.toNumber(),
  };
}

/**
 * Evaluates whether an outstanding balance exceeds an authorized credit limit,
 * accounting for Decimal precision, currency scale, and tolerance.
 */
export function isCreditLimitExceeded(
  totalOutstanding: Decimal | number | string | null | undefined,
  creditLimit: Decimal | number | string | null | undefined,
  tolerance: Decimal | number | string = '0.001',
): boolean {
  if (creditLimit === null || creditLimit === undefined || creditLimit === '') {
    return false;
  }

  const limitDec = toFinancialDecimal(creditLimit);
  const outstandingDec = toFinancialDecimal(totalOutstanding);
  const toleranceDec = toFinancialDecimal(tolerance);

  if (limitDec.lte(0)) {
    // When credit limit is explicitly 0, any positive outstanding balance exceeds it
    return outstandingDec.gt(toleranceDec);
  }

  // Exceeded if outstanding > (limit + tolerance)
  return outstandingDec.gt(limitDec.plus(toleranceDec));
}

export interface LinePricingInput {
  quantity: number;
  pricePerUnit: number;
  /** Percentage discount, e.g. 10 for 10%.  Defaults to 0. */
  discountPercentage?: number;
  /** Tax rate as a percentage, e.g. 9 for 9% GST.  Defaults to 0. */
  taxRate?: number;
  /** Whether the pricePerUnit is inclusive of tax. Defaults to false. */
  isTaxInclusive?: boolean;
}

export interface LinePricingResult {
  /** Net line amount after discount:  qty × price × (1 − disc/100) */
  amount: number;
  /** Tax on the net amount:  amount × (taxRate / 100) or gross - net */
  tax: number;
  /** Gross total:  amount + tax */
  totalAmount: number;
}

/**
 * Compute the pricing breakdown for a single order / invoice line.
 *
 * This is a **pure function** — no side-effects, no DB calls.
 * All inputs must be resolved before calling (e.g. look up the GST rate
 * from the category, resolve the discount from the customer, etc.).
 */
export function computeLinePrice(input: LinePricingInput): LinePricingResult {
  const qtyDec = new Decimal(input.quantity || 0);
  const priceDec = new Decimal(input.pricePerUnit || 0);
  const rawDisc = input.discountPercentage ?? 0;
  const disc = isNaN(Number(rawDisc)) ? 0 : Math.min(Math.max(Number(rawDisc), 0), 100);
  const discDec = new Decimal(disc);
  const taxRateDec = new Decimal(input.taxRate ?? 0);

  if (input.isTaxInclusive === true) {
    const grossDec = qtyDec
      .mul(priceDec)
      .mul(new Decimal(1).minus(discDec.div(100)))
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const divisor = new Decimal(1).plus(taxRateDec.div(100));
    const amountDec = divisor.gt(0)
      ? grossDec.div(divisor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : grossDec;
    const taxDec = grossDec.minus(amountDec);
    const totalAmountDec = grossDec;

    return {
      amount: amountDec.toNumber(),
      tax: taxDec.toNumber(),
      totalAmount: totalAmountDec.toNumber(),
    };
  }

  const amountDec = qtyDec
    .mul(priceDec)
    .mul(new Decimal(1).minus(discDec.div(100)))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const taxDec = amountDec.mul(taxRateDec.div(100)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const totalAmountDec = amountDec.plus(taxDec);

  return {
    amount: amountDec.toNumber(),
    tax: taxDec.toNumber(),
    totalAmount: totalAmountDec.toNumber(),
  };
}

/**
 * Convenience wrapper that returns string values rounded to 2 decimal
 * places — matches the DB column types (numeric stored as text).
 */
export function computeLinePriceForStorage(
  input: LinePricingInput,
): { amount: string; tax: string; totalAmount: string } {
  const result = computeLinePrice(input);
  return {
    amount: result.amount.toFixed(2),
    tax: result.tax.toFixed(2),
    totalAmount: result.totalAmount.toFixed(2),
  };
}

export interface OrderTotalsResult {
  /** Sum of net line amounts */
  subtotal: number;
  /** Sum of line taxes */
  totalTax: number;
  /** Gross total: subtotal + totalTax */
  totalAmount: number;
}

/**
 * Compute aggregate order totals from a list of calculated lines.
 * This guarantees consistency between the frontend display and backend reports.
 */
export function computeOrderTotals(
  lines: Array<{ amount: number | string; tax: number | string }>,
): OrderTotalsResult {
  let subtotalDec = new Decimal(0);
  let totalTaxDec = new Decimal(0);

  for (const l of lines) {
    subtotalDec = subtotalDec.plus(l.amount || 0);
    totalTaxDec = totalTaxDec.plus(l.tax || 0);
  }

  const subtotal = subtotalDec.toDecimalPlaces(2).toNumber();
  const totalTax = totalTaxDec.toDecimalPlaces(2).toNumber();
  const totalAmount = subtotalDec.plus(totalTaxDec).toDecimalPlaces(2).toNumber();

  return {
    subtotal,
    totalTax,
    totalAmount,
  };
}

// ---------------------------------------------------------------------------
// Return Credit Summary
// ---------------------------------------------------------------------------

import { RETURN_RESOLUTION } from './state-machines';

export interface ReturnCreditLineInput {
  /** Quantity being returned */
  quantity: number;
  /** Original unit price from the sales order line */
  pricePerUnit: number;
  /** Discount percentage from the original order line. Defaults to 0. */
  discountPercentage?: number;
  /** Tax rate as a percentage, e.g. 10 for 10% GST. Defaults to 0. */
  taxRate?: number;
  /** Restocking / return fee for this line. Defaults to 0. */
  returnFee?: number;
  /** Resolution for this line (e.g. 'refund' or 'replacement') */
  resolution?: string;
}

export interface ReturnCreditSummary {
  /** Sum of net line amounts (after discount, before tax) */
  subtotal: number;
  /** Total tax across all return lines */
  totalTax: number;
  /** Total restocking / return fees across all lines */
  totalFees: number;
  /** Net credit to the customer: subtotal + totalTax − totalFees */
  netCredit: number;
}

/**
 * Compute aggregate credit totals for a sales return.
 *
 * This is a **pure function** — no side-effects, no DB calls.
 * All per-line inputs (price, discount, tax rate, fee) must be resolved
 * before calling.
 *
 * Formula:  netCredit = subtotal + totalTax − totalFees
 *
 * Uses `computeLinePrice` internally so per-line rounding is consistent
 * with invoices and order totals.
 */
export function computeReturnCreditSummary(
  lines: ReturnCreditLineInput[],
): ReturnCreditSummary {
  let subtotalDec = new Decimal(0);
  let totalTaxDec = new Decimal(0);
  let totalFeesDec = new Decimal(0);

  for (const line of lines) {
    const resolution = line.resolution ?? RETURN_RESOLUTION.REFUND;
    const isRefund = resolution === RETURN_RESOLUTION.REFUND;

    if (isRefund) {
      const pricing = computeLinePrice({
        quantity: line.quantity,
        pricePerUnit: line.pricePerUnit,
        discountPercentage: line.discountPercentage,
        taxRate: line.taxRate,
      });
      subtotalDec = subtotalDec.plus(pricing.amount);
      totalTaxDec = totalTaxDec.plus(pricing.tax);
    }

    totalFeesDec = totalFeesDec.plus(line.returnFee ?? 0);
  }

  const subtotal = subtotalDec.toDecimalPlaces(2).toNumber();
  const totalTax = totalTaxDec.toDecimalPlaces(2).toNumber();
  const totalFees = totalFeesDec.toDecimalPlaces(2).toNumber();
  const netCredit = subtotalDec.plus(totalTaxDec).minus(totalFeesDec).toDecimalPlaces(2).toNumber();

  return { subtotal, totalTax, totalFees, netCredit };
}


// ---------------------------------------------------------------------------
// Product Unit Price Resolution
// ---------------------------------------------------------------------------

export interface ProductPriceFields {
  listPrice?: Decimal | number | string | null;
  tradePrice?: Decimal | number | string | null;
  priceLevel3?: Decimal | number | string | null;
  priceLevel4?: Decimal | number | string | null;
  standardCost?: Decimal | number | string | null;
  weightedAverageCost?: Decimal | number | string | null;
}

export interface ResolveProductPriceOptions {
  /** 'sales' prioritizes selling prices; 'purchase' prioritizes standardCost first. Defaults to 'sales'. */
  mode?: 'sales' | 'purchase';
  /** Optional customer price scale (1 = List, 2 = Trade, 3 = Level 3, 4 = Level 4). */
  priceScale?: number | string | null;
}

/**
 * Resolves the default unit price for a product using strict Decimal > 0 checks
 * (never treating '0.00' as truthy). Respects optional customer priceScale on sales.
 */
export function resolveProductUnitPrice(
  product?: ProductPriceFields | null,
  options?: ResolveProductPriceOptions,
): number {
  if (!product) return 0;
  const mode = options?.mode ?? 'sales';

  const pickFirstPositive = (
    candidates: Array<Decimal | number | string | null | undefined>,
  ): number => {
    for (const raw of candidates) {
      const d = toFinancialDecimal(raw);
      if (d.gt(0)) {
        return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
      }
    }
    return 0;
  };

  if (mode === 'purchase') {
    return pickFirstPositive([
      product.standardCost,
      product.weightedAverageCost,
      product.tradePrice,
      product.listPrice,
    ]);
  }

  // Sales mode: honor customer priceScale (1=List, 2=Trade, 3=Level 3, 4=Level 4), falling back safely
  const scale = Number(options?.priceScale);
  const scalePreferred: Array<Decimal | number | string | null | undefined> =
    scale === 2
      ? [product.tradePrice, product.listPrice, product.priceLevel3, product.priceLevel4]
      : scale === 3
        ? [product.priceLevel3, product.tradePrice, product.listPrice, product.priceLevel4]
        : scale === 4
          ? [product.priceLevel4, product.priceLevel3, product.tradePrice, product.listPrice]
          : [product.listPrice, product.tradePrice, product.priceLevel3, product.priceLevel4];

  return pickFirstPositive(scalePreferred);
}

/**
 * Resolves the inventory valuation unit cost for a product (WAC -> Standard Cost -> '0'),
 * preserving full Decimal precision and never treating '0.00' as truthy.
 */
export function resolveProductUnitCost(
  product?: Pick<ProductPriceFields, 'weightedAverageCost' | 'standardCost'> | null,
): string {
  if (!product) return '0';
  const wac = toFinancialDecimal(product.weightedAverageCost);
  if (wac.gt(0)) return String(product.weightedAverageCost);
  const std = toFinancialDecimal(product.standardCost);
  if (std.gt(0)) return String(product.standardCost);
  return '0';
}

// ---------------------------------------------------------------------------
// Discount Matrix Resolution
// ---------------------------------------------------------------------------

export type DiscountRuleOwnerType = 'customer' | 'customer_group' | 'global';

export interface DiscountRule {
  /** 'customer' = customer-specific rule, 'customer_group' = group-level rule, 'global' = all customers */
  ownerType: DiscountRuleOwnerType;
  /** null = wildcard (applies to all product groups) */
  productGroupId: string | null;
  /** Optional default/auto-populated discount percentage */
  discountPercentage?: string | number | null;
  /** Optional maximum permitted discount percentage */
  maxDiscountPercentage?: string | number | null;
}

export type DiscountLimitScope =
  | 'customer_product_group'
  | 'customer_group_product_group'
  | 'customer'
  | 'customer_group'
  | 'product_group'
  | 'global'
  | 'system_bound';

export interface MaxDiscountResolution {
  /** Effective upper bound in [0, 100] (falls back to '100' when no cap rule matches) */
  effectiveMax: string;
  /** Explicit max discount from the winning rule, or null if uncapped */
  maxDiscountPercentage: string | null;
  /** Which scope governed the cap */
  limitingScope: DiscountLimitScope;
}

export interface LineDiscountPolicy extends MaxDiscountResolution {
  /** Auto-populated default discount, clamped to effectiveMax */
  defaultDiscount: string;
}

function parseClampedPercentage(val: unknown): Decimal | null {
  if (val == null || val === '') return null;
  try {
    const d = new Decimal(String(val));
    if (!d.isFinite()) return null;
    if (d.lt(0)) return new Decimal(0);
    if (d.gt(100)) return new Decimal(100);
    return d;
  } catch {
    return null;
  }
}

/**
 * Resolves the effective maximum allowed discount for a line item (Option B — favour specificity):
 *
 *   Tier 1 (Specific Intersection — overrides all broader rules):
 *     1. customer × product_group
 *     2. customer_group × product_group
 *
 *   Tier 2 (Single-Axis Rules — overrides Global; min() when both axes apply):
 *     - Customer axis: customer × NULL overrides customer_group × NULL
 *     - Product Group axis: global × product_group
 *     - If one or both axes are set, take Decimal.min() of the set axis(es).
 *
 *   Tier 3 (Global Fallback):
 *     - global × NULL (only when neither Tier 1 nor Tier 2 defines a max)
 *
 *   Tier 4 (System Bound):
 *     - 100%
 */
export function resolveEffectiveMaxDiscount(
  rules: DiscountRule[],
  productGroupId: string | null,
): MaxDiscountResolution {
  // Tier 1a: customer × specific product group
  if (productGroupId) {
    const match = rules.find(
      r =>
        r.ownerType === 'customer' &&
        r.productGroupId === productGroupId &&
        parseClampedPercentage(r.maxDiscountPercentage) !== null,
    );
    if (match) {
      const cap = parseClampedPercentage(match.maxDiscountPercentage)!.toString();
      return {
        effectiveMax: cap,
        maxDiscountPercentage: cap,
        limitingScope: 'customer_product_group',
      };
    }
  }

  // Tier 1b: customer_group × specific product group
  if (productGroupId) {
    const match = rules.find(
      r =>
        r.ownerType === 'customer_group' &&
        r.productGroupId === productGroupId &&
        parseClampedPercentage(r.maxDiscountPercentage) !== null,
    );
    if (match) {
      const cap = parseClampedPercentage(match.maxDiscountPercentage)!.toString();
      return {
        effectiveMax: cap,
        maxDiscountPercentage: cap,
        limitingScope: 'customer_group_product_group',
      };
    }
  }

  // Tier 2: Single-Axis rules (override Global; min() when both Customer axis & Product Group axis apply)
  const customerWildcard = rules.find(
    r =>
      r.ownerType === 'customer' &&
      r.productGroupId === null &&
      parseClampedPercentage(r.maxDiscountPercentage) !== null,
  );
  const groupWildcard = rules.find(
    r =>
      r.ownerType === 'customer_group' &&
      r.productGroupId === null &&
      parseClampedPercentage(r.maxDiscountPercentage) !== null,
  );

  const customerAxisCap: { val: Decimal; scope: DiscountLimitScope } | null =
    customerWildcard
      ? {
          val: parseClampedPercentage(customerWildcard.maxDiscountPercentage)!,
          scope: 'customer',
        }
      : groupWildcard
        ? {
            val: parseClampedPercentage(groupWildcard.maxDiscountPercentage)!,
            scope: 'customer_group',
          }
        : null;

  const pgRule = productGroupId
    ? rules.find(
        r =>
          r.ownerType === 'global' &&
          r.productGroupId === productGroupId &&
          parseClampedPercentage(r.maxDiscountPercentage) !== null,
      )
    : undefined;

  const productGroupAxisCap: { val: Decimal; scope: DiscountLimitScope } | null =
    pgRule
      ? {
          val: parseClampedPercentage(pgRule.maxDiscountPercentage)!,
          scope: 'product_group',
        }
      : null;

  if (customerAxisCap && productGroupAxisCap) {
    const winner = productGroupAxisCap.val.lte(customerAxisCap.val)
      ? productGroupAxisCap
      : customerAxisCap;
    const cap = winner.val.toString();
    return {
      effectiveMax: cap,
      maxDiscountPercentage: cap,
      limitingScope: winner.scope,
    };
  }
  if (customerAxisCap) {
    const cap = customerAxisCap.val.toString();
    return {
      effectiveMax: cap,
      maxDiscountPercentage: cap,
      limitingScope: customerAxisCap.scope,
    };
  }
  if (productGroupAxisCap) {
    const cap = productGroupAxisCap.val.toString();
    return {
      effectiveMax: cap,
      maxDiscountPercentage: cap,
      limitingScope: productGroupAxisCap.scope,
    };
  }

  // Tier 3: Global fallback (global × NULL)
  const globalWildcard = rules.find(
    r =>
      r.ownerType === 'global' &&
      r.productGroupId === null &&
      parseClampedPercentage(r.maxDiscountPercentage) !== null,
  );
  if (globalWildcard) {
    const cap = parseClampedPercentage(
      globalWildcard.maxDiscountPercentage,
    )!.toString();
    return {
      effectiveMax: cap,
      maxDiscountPercentage: cap,
      limitingScope: 'global',
    };
  }

  // Tier 4: Uncapped (system mathematical bound)
  return {
    effectiveMax: '100',
    maxDiscountPercentage: null,
    limitingScope: 'system_bound',
  };
}

/**
 * Resolves the effective default discount for a line item using most-specific-wins,
 * clamped by the effective maximum discount so auto-populated defaults never violate a cap.
 *
 * Cascade (first match with non-null discountPercentage wins):
 *   1. customer × product_group
 *   2. customer_group × product_group
 *   3. customer × wildcard (null product_group)
 *   4. customer_group × wildcard (null product_group)
 *   5. global × product_group
 *   6. global × wildcard (null product_group)
 *   7. 0%
 *
 * @param rules - All discount_matrix rows relevant to this customer + customer group + global
 * @param productGroupId - The product group of the line item (null if product has no group)
 */
export function resolveEffectiveDiscount(
  rules: DiscountRule[],
  productGroupId: string | null,
): string {
  return resolveLineDiscountPolicy(rules, productGroupId).defaultDiscount;
}

/**
 * Resolves both default discount (clamped to max) and effective max discount in one pass.
 */
export function resolveLineDiscountPolicy(
  rules: DiscountRule[],
  productGroupId: string | null,
): LineDiscountPolicy {
  const maxRes = resolveEffectiveMaxDiscount(rules, productGroupId);
  const maxDec = new Decimal(maxRes.effectiveMax);

  const findDefault = (
    ownerType: DiscountRuleOwnerType,
    pgId: string | null,
  ): Decimal | null => {
    const match = rules.find(
      r =>
        r.ownerType === ownerType &&
        r.productGroupId === pgId &&
        parseClampedPercentage(r.discountPercentage) !== null,
    );
    return match ? parseClampedPercentage(match.discountPercentage) : null;
  };

  let resolved: Decimal | null = null;
  if (productGroupId) {
    resolved =
      findDefault('customer', productGroupId) ??
      findDefault('customer_group', productGroupId);
  }
  if (resolved === null) {
    resolved =
      findDefault('customer', null) ?? findDefault('customer_group', null);
  }
  if (resolved === null && productGroupId) {
    resolved = findDefault('global', productGroupId);
  }
  if (resolved === null) {
    resolved = findDefault('global', null);
  }

  const rawDefault = resolved ?? new Decimal(0);
  const clampedDefault = Decimal.min(rawDefault, maxDec);

  return {
    ...maxRes,
    defaultDiscount: clampedDefault.toString(),
  };
}

// ---------------------------------------------------------------------------
// Tax Category Label Formatting
// ---------------------------------------------------------------------------

export interface TaxCategoryLabelInput {
  title?: string | null;
  code?: string | null;
  rate?: string | number | null;
}

/**
 * Standardised tax category label formatter for dropdowns and detail displays.
 * Format: `Title (Rate%)` e.g. "GST Standard (10%)" or "Zero Rated (0%)"
 */
export function getTaxLabel(category?: TaxCategoryLabelInput | null): string {
  if (!category) return '—';
  const rateDec = new Decimal(category.rate || '0');
  const pct = rateDec.isNaN() ? 0 : rateDec.toNumber();
  const formattedPct = pct % 1 === 0 ? pct.toFixed(0) : pct.toString();
  const title = category.title || category.code || 'Tax Category';
  return `${title} (${formattedPct}%)`;
}

// ---------------------------------------------------------------------------
// Proration & Remainder Absorption (Largest Remainder Method / Hare-Niemeyer)
// ---------------------------------------------------------------------------

export interface ProrationTarget<T> {
  item: T;
  weight: Decimal | number | string;
}

export interface ProrationResult<T> {
  item: T;
  allocatedAmount: Decimal;
  allocatedString: string;
}

/**
 * Distributes a lump-sum amount across line items using the Largest Remainder Method (Hare-Niemeyer).
 * Guarantees that: Sum(allocatedAmount) === totalAmount down to the last cent.
 */
export function distributeLumpSum<T>(
  totalAmount: Decimal | number | string,
  targets: ProrationTarget<T>[],
  decimals = 2,
): ProrationResult<T>[] {
  const totalDec = new Decimal(totalAmount || 0);
  if (targets.length === 0) return [];
  if (targets.length === 1) {
    return [
      {
        item: targets[0].item,
        allocatedAmount: totalDec,
        allocatedString: totalDec.toFixed(decimals),
      },
    ];
  }

  const weights = targets.map((t) => new Decimal(t.weight || 0));
  const totalWeight = weights.reduce((acc, w) => acc.plus(w), new Decimal(0));

  // If total weight is zero, distribute evenly across all lines
  const effectiveWeights = totalWeight.isZero()
    ? targets.map(() => new Decimal(1))
    : weights;
  const effectiveTotalWeight = totalWeight.isZero()
    ? new Decimal(targets.length)
    : totalWeight;

  const multiplier = new Decimal(10).pow(decimals);

  // Step 1 & 2: Calculate floored units and remainders
  const allocations = targets.map((target, idx) => {
    const weight = effectiveWeights[idx];
    const exactAlloc = totalDec.mul(weight).div(effectiveTotalWeight);
    const scaled = exactAlloc.mul(multiplier);
    const flooredUnits = scaled.floor();
    const remainder = scaled.minus(flooredUnits);

    return {
      index: idx,
      item: target.item,
      flooredUnits,
      remainder,
    };
  });

  // Step 3: Compute remaining units (cents) to allocate
  const sumFloored = allocations.reduce(
    (acc, a) => acc.plus(a.flooredUnits),
    new Decimal(0),
  );
  const totalUnits = totalDec.mul(multiplier).round();
  let remainingUnits = totalUnits.minus(sumFloored).toNumber();

  // Step 4: Sort indices by remainder descending (largest remainder gets extra cent)
  const sortedByRemainder = [...allocations].sort((a, b) => {
    const cmp = b.remainder.comparedTo(a.remainder);
    return cmp !== 0 ? cmp : a.index - b.index; // Stable tie-breaker
  });

  // Step 5: Distribute +1 cent to largest remainders
  const finalUnitsMap = new Map<number, Decimal>();
  for (const entry of sortedByRemainder) {
    let units = entry.flooredUnits;
    if (remainingUnits > 0) {
      units = units.plus(1);
      remainingUnits--;
    } else if (remainingUnits < 0) {
      units = units.minus(1);
      remainingUnits++;
    }
    finalUnitsMap.set(entry.index, units);
  }

  // Step 6: Format result matching original input order
  return targets.map((target, idx) => {
    const units = finalUnitsMap.get(idx)!;
    const finalAlloc = units.div(multiplier);
    return {
      item: target.item,
      allocatedAmount: finalAlloc,
      allocatedString: finalAlloc.toFixed(decimals),
    };
  });
}

/**
 * Convenience wrapper for distributing a total amount pro-rata across weighted targets.
 */
export function distributeProRata<T>(
  totalAmount: Decimal | number | string,
  targets: ProrationTarget<T>[],
  decimals = 2,
): ProrationResult<T>[] {
  return distributeLumpSum(totalAmount, targets, decimals);
}


