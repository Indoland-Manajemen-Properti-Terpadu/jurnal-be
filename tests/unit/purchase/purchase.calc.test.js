const { calculatePurchaseTotals, allocate } = require('../../../src/modules/purchase/purchase.calc');

const sum = (list, field) => list.reduce((total, item) => total + item[field], 0);

describe('allocate', () => {
  test('shares in proportion and adds up to the total exactly', () => {
    expect(allocate(100, [1, 1, 1], 2)).toEqual([33.34, 33.33, 33.33]);
    expect(allocate(10, [3, 1], 2)).toEqual([7.5, 2.5]);
  });

  test('gives nothing when there is nothing to share or nothing to share over', () => {
    expect(allocate(0, [1, 2], 2)).toEqual([0, 0]);
    expect(allocate(50, [0, 0], 2)).toEqual([0, 0]);
  });

  test.each([
    [1000, [1, 1, 1, 1, 1, 1, 1], 2],
    [0.07, [5, 3, 2], 2],
    [12345.67, [100.1, 200.2, 300.3], 2],
  ])('always adds up: %p over %p', (total, weights, precision) => {
    const shares = allocate(total, weights, precision);
    expect(
      Math.round(
        sum(
          shares.map((s) => ({ s })),
          's'
        ) * 100
      )
    ).toBe(Math.round(total * 100));
  });
});

describe('calculatePurchaseTotals', () => {
  test('the tax follows the amount after the discount, the withholding follows the subtotal after discount', () => {
    const result = calculatePurchaseTotals({
      items: [
        { quantity: 2, unitPrice: 50000, taxRate: 11 },
        { quantity: 1, unitPrice: 100000, taxRate: 0 },
      ],
      discountType: 'percentage',
      discountValue: 10,
      withholdingType: 'percentage',
      withholdingValue: 2,
    });
    expect(result.subtotal).toBe(200000);
    expect(result.discountAmount).toBe(20000);
    // 10.000 of the discount falls on each item: tax = (100.000 - 10.000) x 11%
    expect(result.items.map((i) => [i.amount, i.discountAmount, i.taxAmount])).toEqual([
      [100000, 10000, 9900],
      [100000, 10000, 0],
    ]);
    expect(result.taxAmount).toBe(9900);
    expect(result.total).toBe(189900);
    // PPh: 2% of 180.000 (subtotal after discount)
    expect(result.withholdingAmount).toBe(3600);
    expect(result.finalAmount).toBe(186300);
  });

  test('a price that includes tax is split into base amount and tax', () => {
    const result = calculatePurchaseTotals({
      items: [{ quantity: 1, unitPrice: 111000, taxRate: 11 }],
      isPriceIncludeTax: true,
    });
    expect(result.subtotal).toBe(100000);
    expect(result.taxAmount).toBe(11000);
    expect(result.total).toBe(111000);
  });

  test('a nominal discount lowers the tax base and a nominal withholding is taken as it is', () => {
    const result = calculatePurchaseTotals({
      items: [{ quantity: 1, unitPrice: 100000, taxRate: 11 }],
      discountType: 'nominal',
      discountValue: 5000,
      withholdingType: 'nominal',
      withholdingValue: 2000,
    });
    expect(result.discountAmount).toBe(5000);
    expect(result.taxAmount).toBe(10450);
    expect(result.total).toBe(105450);
    expect(result.finalAmount).toBe(103450);
  });

  test('the discount cannot exceed the subtotal and the withholding cannot exceed the total', () => {
    const result = calculatePurchaseTotals({
      items: [{ quantity: 1, unitPrice: 1000, taxRate: 0 }],
      discountType: 'nominal',
      discountValue: 5000,
      withholdingType: 'nominal',
      withholdingValue: 5000,
    });
    expect(result.discountAmount).toBe(1000);
    expect(result.total).toBe(0);
    expect(result.withholdingAmount).toBe(0);
    expect(result.finalAmount).toBe(0);
  });

  test('item discounts add up to the document discount and totals add up to the lines', () => {
    const items = [1, 2, 3].map(() => ({ quantity: 3, unitPrice: 33.333, taxRate: 11 }));
    const result = calculatePurchaseTotals({ items, discountType: 'nominal', discountValue: 10 }, 2);
    expect(Math.round(sum(result.items, 'discountAmount') * 100)).toBe(Math.round(result.discountAmount * 100));
    expect(Math.round(sum(result.items, 'amount') * 100)).toBe(Math.round(result.subtotal * 100));
    expect(Math.round(sum(result.items, 'taxAmount') * 100)).toBe(Math.round(result.taxAmount * 100));
    expect(result.total).toBeCloseTo(result.subtotal - result.discountAmount + result.taxAmount, 2);
  });

  test('an item without tax rate has no tax', () => {
    const result = calculatePurchaseTotals({ items: [{ quantity: 4, unitPrice: 2500 }] });
    expect(result.taxAmount).toBe(0);
    expect(result.finalAmount).toBe(10000);
  });
});
