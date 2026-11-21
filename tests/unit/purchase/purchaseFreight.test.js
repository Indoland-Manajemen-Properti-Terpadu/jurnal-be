const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');

// the reference example: freight Rp 91.000 over Map plastik (DPP 350.000) and Kertas A4 (DPP 560.000)
const items = [
  { quantity: 100, unitPrice: 3500 },
  { quantity: 10, unitPrice: 56000 },
];

describe('freight (ongkir) of a purchase document', () => {
  test('is shared over the lines in proportion to their DPP', () => {
    const { items: priced, freightAmount } = calculatePurchaseTotals({ items, freightAmount: 91000 });
    expect(priced.map((i) => i.freightAmount)).toEqual([35000, 56000]);
    expect(freightAmount).toBe(91000);
    // per unit: 350 and 5.600, so the cost per unit is 3.850 and 61.600
    expect(3500 + priced[0].freightAmount / 100).toBe(3850);
    expect(56000 + priced[1].freightAmount / 10).toBe(61600);
  });

  test('is taken after the discount of each line', () => {
    const { items: priced } = calculatePurchaseTotals({
      items,
      discountType: 'nominal',
      discountValue: 91000,
      freightAmount: 91000,
    });
    // DPP after discount: 350.000 - 35.000 and 560.000 - 56.000, still 38,46% and 61,54%
    expect(priced.map((i) => i.freightAmount)).toEqual([35000, 56000]);
  });

  test('adds to the total, is not taxed, and is not part of the withholding base', () => {
    const base = calculatePurchaseTotals({
      items: [{ ...items[0], taxRate: 11 }],
      withholdingType: 'percentage',
      withholdingValue: 2,
    });
    const withFreight = calculatePurchaseTotals({
      items: [{ ...items[0], taxRate: 11 }],
      freightAmount: 10000,
      withholdingType: 'percentage',
      withholdingValue: 2,
    });
    expect(withFreight.taxAmount).toBe(base.taxAmount);
    expect(withFreight.withholdingAmount).toBe(base.withholdingAmount);
    expect(withFreight.total).toBe(base.total + 10000);
    expect(withFreight.finalAmount).toBe(base.finalAmount + 10000);
  });

  test('is zero when not given, and never negative', () => {
    expect(calculatePurchaseTotals({ items }).freightAmount).toBe(0);
    expect(calculatePurchaseTotals({ items, freightAmount: -5 }).freightAmount).toBe(0);
  });

  test('shares add up to the freight exactly', () => {
    const odd = [
      { quantity: 3, unitPrice: 3333 },
      { quantity: 7, unitPrice: 1111 },
      { quantity: 1, unitPrice: 999 },
    ];
    const { items: priced, freightAmount } = calculatePurchaseTotals({ items: odd, freightAmount: 1000 });
    expect(priced.reduce((s, i) => s + i.freightAmount, 0)).toBeCloseTo(1000, 2);
    expect(freightAmount).toBe(1000);
  });
});
