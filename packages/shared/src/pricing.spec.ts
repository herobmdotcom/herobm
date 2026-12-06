import {
  computeLinePrice,
  computeOrderTotals,
  computeReturnCreditSummary,
  getTaxLabel,
  resolveEffectiveDiscount,
  resolveEffectiveMaxDiscount,
  resolveLineDiscountPolicy,
  resolveProductUnitCost,
  resolveProductUnitPrice,
} from './pricing';

// ---------------------------------------------------------------------------
// computeLinePrice
// ---------------------------------------------------------------------------

describe('computeLinePrice', () => {
  it('calculates basic qty × price', () => {
    const result = computeLinePrice({ quantity: 5, pricePerUnit: 20 });
    expect(result.amount).toBe(100);
    expect(result.tax).toBe(0);
    expect(result.totalAmount).toBe(100);
  });

  it('applies discount percentage', () => {
    const result = computeLinePrice({
      quantity: 10,
      pricePerUnit: 50,
      discountPercentage: 10,
    });
    expect(result.amount).toBe(450); // 10 × 50 × 0.9
    expect(result.tax).toBe(0);
    expect(result.totalAmount).toBe(450);
  });

  it('applies tax rate', () => {
    const result = computeLinePrice({
      quantity: 1,
      pricePerUnit: 96.88,
      taxRate: 10,
    });
    expect(result.amount).toBe(96.88);
    expect(result.tax).toBe(9.69); // 96.88 × 0.10 = 9.688 → rounded to 9.69
    expect(result.totalAmount).toBe(106.57);
  });

  it('applies both discount and tax', () => {
    const result = computeLinePrice({
      quantity: 2,
      pricePerUnit: 100,
      discountPercentage: 20,
      taxRate: 10,
    });
    expect(result.amount).toBe(160); // 2 × 100 × 0.8
    expect(result.tax).toBe(16); // 160 × 0.10
    expect(result.totalAmount).toBe(176);
  });

  it('handles zero quantity', () => {
    const result = computeLinePrice({ quantity: 0, pricePerUnit: 50 });
    expect(result.amount).toBe(0);
    expect(result.tax).toBe(0);
    expect(result.totalAmount).toBe(0);
  });

  it('handles 100% discount', () => {
    const result = computeLinePrice({
      quantity: 5,
      pricePerUnit: 20,
      discountPercentage: 100,
      taxRate: 10,
    });
    expect(result.amount).toBe(0);
    expect(result.tax).toBe(0);
    expect(result.totalAmount).toBe(0);
  });

  it('clamps discount greater than 100% to 100%', () => {
    const result = computeLinePrice({
      quantity: 5,
      pricePerUnit: 20,
      discountPercentage: 150,
      taxRate: 10,
    });
    expect(result.amount).toBe(0);
    expect(result.tax).toBe(0);
    expect(result.totalAmount).toBe(0);
  });

  it('clamps negative discount to 0%', () => {
    const result = computeLinePrice({
      quantity: 5,
      pricePerUnit: 20,
      discountPercentage: -20,
      taxRate: 10,
    });
    expect(result.amount).toBe(100);
    expect(result.tax).toBe(10);
    expect(result.totalAmount).toBe(110);
  });

  it('rounds amounts to 2 decimal places', () => {
    // 3 × 33.33 = 99.99, tax = 99.99 × 0.10 = 9.999 → 10.00
    const result = computeLinePrice({
      quantity: 3,
      pricePerUnit: 33.33,
      taxRate: 10,
    });
    expect(result.amount).toBe(99.99);
    expect(result.tax).toBe(10);
    expect(result.totalAmount).toBe(109.99);
  });
});

// ---------------------------------------------------------------------------
// computeOrderTotals
// ---------------------------------------------------------------------------

describe('computeOrderTotals', () => {
  it('sums line amounts and taxes', () => {
    const result = computeOrderTotals([
      { amount: 100, tax: 10 },
      { amount: 200, tax: 20 },
    ]);
    expect(result.subtotal).toBe(300);
    expect(result.totalTax).toBe(30);
    expect(result.totalAmount).toBe(330);
  });

  it('handles string inputs', () => {
    const result = computeOrderTotals([
      { amount: '96.88', tax: '9.69' },
    ]);
    expect(result.subtotal).toBe(96.88);
    expect(result.totalTax).toBe(9.69);
    expect(result.totalAmount).toBe(106.57);
  });

  it('handles empty array', () => {
    const result = computeOrderTotals([]);
    expect(result.subtotal).toBe(0);
    expect(result.totalTax).toBe(0);
    expect(result.totalAmount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// computeReturnCreditSummary
// ---------------------------------------------------------------------------

describe('computeReturnCreditSummary', () => {
  it('calculates subtotal, tax, fees, and netCredit for a single line', () => {
    const result = computeReturnCreditSummary([
      {
        quantity: 1,
        pricePerUnit: 96.88,
        discountPercentage: 0,
        taxRate: 10,
        returnFee: 10,
      },
    ]);
    expect(result.subtotal).toBe(96.88);
    expect(result.totalTax).toBe(9.69); // 96.88 × 0.10 rounded
    expect(result.totalFees).toBe(10);
    expect(result.netCredit).toBe(96.57); // 96.88 + 9.69 - 10
  });

  it('aggregates multiple lines', () => {
    const result = computeReturnCreditSummary([
      { quantity: 2, pricePerUnit: 50, taxRate: 10, returnFee: 5 },
      { quantity: 1, pricePerUnit: 100, taxRate: 10, returnFee: 0 },
    ]);
    // Line 1: amount=100, tax=10, fee=5
    // Line 2: amount=100, tax=10, fee=0
    expect(result.subtotal).toBe(200);
    expect(result.totalTax).toBe(20);
    expect(result.totalFees).toBe(5);
    expect(result.netCredit).toBe(215); // 200 + 20 - 5
  });

  it('handles zero fees', () => {
    const result = computeReturnCreditSummary([
      { quantity: 1, pricePerUnit: 100, taxRate: 10 },
    ]);
    expect(result.subtotal).toBe(100);
    expect(result.totalTax).toBe(10);
    expect(result.totalFees).toBe(0);
    expect(result.netCredit).toBe(110); // 100 + 10 - 0
  });

  it('handles zero tax', () => {
    const result = computeReturnCreditSummary([
      { quantity: 5, pricePerUnit: 20, taxRate: 0, returnFee: 10 },
    ]);
    expect(result.subtotal).toBe(100);
    expect(result.totalTax).toBe(0);
    expect(result.totalFees).toBe(10);
    expect(result.netCredit).toBe(90);
  });

  it('applies discount correctly', () => {
    const result = computeReturnCreditSummary([
      {
        quantity: 2,
        pricePerUnit: 100,
        discountPercentage: 25,
        taxRate: 10,
        returnFee: 15,
      },
    ]);
    // amount = 2 × 100 × 0.75 = 150
    // tax = 150 × 0.10 = 15
    expect(result.subtotal).toBe(150);
    expect(result.totalTax).toBe(15);
    expect(result.totalFees).toBe(15);
    expect(result.netCredit).toBe(150); // 150 + 15 - 15
  });

  it('handles empty lines array', () => {
    const result = computeReturnCreditSummary([]);
    expect(result.subtotal).toBe(0);
    expect(result.totalTax).toBe(0);
    expect(result.totalFees).toBe(0);
    expect(result.netCredit).toBe(0);
  });

  it('rounds correctly with fractional amounts', () => {
    const result = computeReturnCreditSummary([
      { quantity: 3, pricePerUnit: 33.33, taxRate: 10, returnFee: 7.77 },
    ]);
    // amount = 3 × 33.33 = 99.99, tax = 99.99 × 0.10 = 9.999 → 10.00
    expect(result.subtotal).toBe(99.99);
    expect(result.totalTax).toBe(10);
    expect(result.totalFees).toBe(7.77);
    expect(result.netCredit).toBe(102.22); // 99.99 + 10.00 - 7.77
  });

  it('matches the invoice scenario from the UI bug', () => {
    // The exact scenario that was reported: A$96.88 item with 10% GST and $10 fee
    const result = computeReturnCreditSummary([
      { quantity: 1, pricePerUnit: 96.88, taxRate: 10, returnFee: 10 },
    ]);
    // Before fix: UI showed netCredit = 96.88 - 10 = 86.88 (missing tax)
    // After fix: netCredit = 96.88 + 9.69 - 10 = 96.57
    expect(result.netCredit).toBe(96.57);
  });

  it('handles mixed refund and replacement lines correctly', () => {
    // Line 1: Refund qty 2 @ $50 with 10% GST and $5 fee -> subtotal 100, tax 10, fee 5
    // Line 2: Replacement qty 1 @ $100 with 10% GST and $10 fee -> subtotal 0 (replacement), tax 0, fee 10
    const result = computeReturnCreditSummary([
      {
        quantity: 2,
        pricePerUnit: 50,
        taxRate: 10,
        returnFee: 5,
        resolution: 'refund',
      },
      {
        quantity: 1,
        pricePerUnit: 100,
        taxRate: 10,
        returnFee: 10,
        resolution: 'replacement',
      },
    ]);

    expect(result.subtotal).toBe(100);
    expect(result.totalTax).toBe(10);
    expect(result.totalFees).toBe(15);
    expect(result.netCredit).toBe(95); // 100 + 10 - 15
  });

  it('handles all-replacement return with fees', () => {
    // Replacement line with fee generates $0 subtotal/tax, but retains fee deduction
    const result = computeReturnCreditSummary([
      {
        quantity: 5,
        pricePerUnit: 40,
        taxRate: 10,
        returnFee: 12.5,
        resolution: 'replacement',
      },
    ]);

    expect(result.subtotal).toBe(0);
    expect(result.totalTax).toBe(0);
    expect(result.totalFees).toBe(12.5);
    expect(result.netCredit).toBe(-12.5);
  });

  it('handles complex multi-line return with discounts, fees, and mixed resolutions', () => {
    // Line 1: Refund qty 4 @ $100, 20% disc ($320 net), 10% tax ($32 tax), $15 fee
    // Line 2: Replacement qty 2 @ $200, 10% disc, 10% tax, $20 fee
    // Line 3: Refund qty 1 @ $50, 0% disc ($50 net), 5% tax ($2.50 tax), $0 fee
    const result = computeReturnCreditSummary([
      {
        quantity: 4,
        pricePerUnit: 100,
        discountPercentage: 20,
        taxRate: 10,
        returnFee: 15,
        resolution: 'refund',
      },
      {
        quantity: 2,
        pricePerUnit: 200,
        discountPercentage: 10,
        taxRate: 10,
        returnFee: 20,
        resolution: 'replacement',
      },
      {
        quantity: 1,
        pricePerUnit: 50,
        discountPercentage: 0,
        taxRate: 5,
        returnFee: 0,
        resolution: 'refund',
      },
    ]);

    expect(result.subtotal).toBe(370); // 320 + 50
    expect(result.totalTax).toBe(34.5); // 32 + 2.5
    expect(result.totalFees).toBe(35); // 15 + 20
    expect(result.netCredit).toBe(369.5); // 370 + 34.5 - 35
  });
});

describe('getTaxLabel', () => {
  it('formats integer tax rate', () => {
    expect(getTaxLabel({ title: 'GST Standard', rate: '10' })).toBe('GST Standard (10%)');
  });

  it('formats fractional tax rate', () => {
    expect(getTaxLabel({ title: 'Reduced Rate', rate: '5.5' })).toBe('Reduced Rate (5.5%)');
  });

  it('falls back to code if title is missing', () => {
    expect(getTaxLabel({ code: 'GST_EXEMPT', rate: 0 })).toBe('GST_EXEMPT (0%)');
  });

  it('handles null/undefined category', () => {
    expect(getTaxLabel(null)).toBe('—');
  });
});

describe('resolveEffectiveDiscount', () => {
  it('clamps discount percentage > 100% to 100', () => {
    const rules = [
      {
        ownerType: 'customer' as const,
        productGroupId: 'pg-1',
        discountPercentage: '150',
      },
    ];
    expect(resolveEffectiveDiscount(rules, 'pg-1')).toBe('100');
  });

  it('clamps negative discount percentage to 0', () => {
    const rules = [
      {
        ownerType: 'customer' as const,
        productGroupId: 'pg-1',
        discountPercentage: '-15',
      },
    ];
    expect(resolveEffectiveDiscount(rules, 'pg-1')).toBe('0');
  });

  it('skips cap-only rows (null discountPercentage) when resolving default and clamps to effectiveMax', () => {
    const rules = [
      {
        ownerType: 'customer_group' as const,
        productGroupId: null,
        discountPercentage: '15',
        maxDiscountPercentage: '20',
      },
      {
        ownerType: 'global' as const,
        productGroupId: 'pg-cables',
        discountPercentage: null,
        maxDiscountPercentage: '5',
      },
    ];
    const policy = resolveLineDiscountPolicy(rules, 'pg-cables');
    expect(policy.effectiveMax).toBe('5');
    expect(policy.limitingScope).toBe('product_group');
    expect(policy.defaultDiscount).toBe('5');
  });
});

describe('resolveEffectiveMaxDiscount', () => {
  it('returns system_bound 100 when no rules define a max', () => {
    expect(resolveEffectiveMaxDiscount([], 'pg-1')).toEqual({
      effectiveMax: '100',
      maxDiscountPercentage: null,
      limitingScope: 'system_bound',
    });
  });

  it('uses global as strict Tier 3 fallback when no more specific rule exists', () => {
    const rules = [
      { ownerType: 'global' as const, productGroupId: null, maxDiscountPercentage: '15' },
    ];
    expect(resolveEffectiveMaxDiscount(rules, 'pg-1')).toEqual({
      effectiveMax: '15',
      maxDiscountPercentage: '15',
      limitingScope: 'global',
    });
  });

  it('overrides global fallback with a higher single-axis customer group or product group max', () => {
    const rules = [
      { ownerType: 'global' as const, productGroupId: null, maxDiscountPercentage: '15' },
      { ownerType: 'customer_group' as const, productGroupId: null, maxDiscountPercentage: '25' },
    ];
    expect(resolveEffectiveMaxDiscount(rules, 'pg-1')).toEqual({
      effectiveMax: '25',
      maxDiscountPercentage: '25',
      limitingScope: 'customer_group',
    });
  });

  it('takes min() across Customer axis and Product Group axis when both are set (Tier 2)', () => {
    const rules = [
      { ownerType: 'global' as const, productGroupId: null, maxDiscountPercentage: '10' },
      { ownerType: 'customer_group' as const, productGroupId: null, maxDiscountPercentage: '25' },
      { ownerType: 'global' as const, productGroupId: 'pg-cables', maxDiscountPercentage: '12' },
    ];
    expect(resolveEffectiveMaxDiscount(rules, 'pg-cables')).toEqual({
      effectiveMax: '12',
      maxDiscountPercentage: '12',
      limitingScope: 'product_group',
    });
  });

  it('prefers customer wildcard over customer_group wildcard on the customer axis', () => {
    const rules = [
      { ownerType: 'customer_group' as const, productGroupId: null, maxDiscountPercentage: '10' },
      { ownerType: 'customer' as const, productGroupId: null, maxDiscountPercentage: '22' },
    ];
    expect(resolveEffectiveMaxDiscount(rules, 'pg-1')).toEqual({
      effectiveMax: '22',
      maxDiscountPercentage: '22',
      limitingScope: 'customer',
    });
  });

  it('gives Tier 1 intersection precedence over all single-axis and global rules', () => {
    const rules = [
      { ownerType: 'global' as const, productGroupId: null, maxDiscountPercentage: '10' },
      { ownerType: 'customer_group' as const, productGroupId: null, maxDiscountPercentage: '15' },
      { ownerType: 'global' as const, productGroupId: 'pg-cables', maxDiscountPercentage: '5' },
      {
        ownerType: 'customer_group' as const,
        productGroupId: 'pg-cables',
        maxDiscountPercentage: '18',
      },
      {
        ownerType: 'customer' as const,
        productGroupId: 'pg-cables',
        maxDiscountPercentage: '30',
      },
    ];
    expect(resolveEffectiveMaxDiscount(rules, 'pg-cables')).toEqual({
      effectiveMax: '30',
      maxDiscountPercentage: '30',
      limitingScope: 'customer_product_group',
    });
  });
});

describe('resolveProductUnitPrice', () => {
  it('ignores "0.00" string prices and falls back to the first positive price', () => {
    expect(
      resolveProductUnitPrice({
        listPrice: '0.00',
        tradePrice: '45.50',
      }),
    ).toBe(45.5);

    expect(
      resolveProductUnitPrice({
        listPrice: '89.95',
        tradePrice: '0.00',
      }),
    ).toBe(89.95);
  });

  it('respects customer priceScale (1=List, 2=Trade, 3=Level3, 4=Level4) with safe fallbacks', () => {
    const product = {
      listPrice: '100.00',
      tradePrice: '80.00',
      priceLevel3: '70.00',
      priceLevel4: '60.00',
    };
    expect(resolveProductUnitPrice(product, { priceScale: 1 })).toBe(100);
    expect(resolveProductUnitPrice(product, { priceScale: 2 })).toBe(80);
    expect(resolveProductUnitPrice(product, { priceScale: 3 })).toBe(70);
    expect(resolveProductUnitPrice(product, { priceScale: 4 })).toBe(60);
    // Falls back if the requested scale is 0.00
    expect(
      resolveProductUnitPrice({ listPrice: '100.00', tradePrice: '0.00' }, { priceScale: 2 }),
    ).toBe(100);
  });

  it('prioritizes standardCost and weightedAverageCost in purchase mode', () => {
    expect(
      resolveProductUnitPrice(
        { standardCost: '0.00', weightedAverageCost: '32.40', listPrice: '90.00' },
        { mode: 'purchase' },
      ),
    ).toBe(32.4);
    expect(
      resolveProductUnitPrice(
        { standardCost: '25.00', weightedAverageCost: '32.40' },
        { mode: 'purchase' },
      ),
    ).toBe(25);
  });

  it('returns 0 for null or unpriced products', () => {
    expect(resolveProductUnitPrice(null)).toBe(0);
    expect(resolveProductUnitPrice({ listPrice: '0.00', tradePrice: null })).toBe(0);
  });
});

describe('resolveProductUnitCost', () => {
  it('prefers positive weightedAverageCost over standardCost and preserves precision', () => {
    expect(
      resolveProductUnitCost({ weightedAverageCost: '12.3456', standardCost: '10.00' }),
    ).toBe('12.3456');
  });

  it('falls back to standardCost when weightedAverageCost is 0.00 or null', () => {
    expect(
      resolveProductUnitCost({ weightedAverageCost: '0.00', standardCost: '10.50' }),
    ).toBe('10.50');
    expect(resolveProductUnitCost(null)).toBe('0');
  });
});

