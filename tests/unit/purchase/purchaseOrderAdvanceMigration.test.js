const { splitLegacyAdvanceLines } = require('../../../src/modules/purchaseOrder/purchaseOrder.advanceMigration');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');
const { advanceAmountOfPriced } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

describe('legacy DP invoice backfill', () => {
  const order = {
    advanceAmount: 20000,
    termSnapshot: { advanceType: 'partial', advancePercent: 20, billingSplit: 'single' },
    items: [{ _id: 'physical', description: 'Jasa', quantity: 2, unitPrice: 50000, schedule: { kind: 'FULL' } }],
  };

  test('keeps the physical line id and quantity and allocates the DP without changing the total', () => {
    const lines = splitLegacyAdvanceLines(order);
    expect(lines).toMatchObject([
      { billOnly: true, quantity: 1, unitPrice: 20000, schedule: { kind: 'ADVANCE' } },
      { _id: 'physical', quantity: 2, unitPrice: 40000, schedule: { kind: 'FULL' } },
    ]);
    expect(lines[0]._id).toBeUndefined();
    expect(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)).toBe(100000);
  });

  test('rejects an order with an existing advance line', () => {
    expect(() => splitLegacyAdvanceLines({ ...order, items: [{ schedule: { kind: 'ADVANCE' } }] })).toThrow(
      'sudah memiliki baris'
    );
  });

  test.each([
    [392000, 87024],
    [100000, 22200],
  ])('keeps taxed order %s total and invoices DP %s', (price, expectedAdvance) => {
    const source = {
      ...order,
      advanceAmount: expectedAdvance,
      items: [{ ...order.items[0], quantity: 1, unitPrice: price, taxRate: 11 }],
    };
    const before = calculatePurchaseTotals({ items: source.items });
    const after = calculatePurchaseTotals({ items: splitLegacyAdvanceLines(source) });
    expect(after.total).toBe(before.total);
    expect(advanceAmountOfPriced(after, source.termSnapshot)).toBe(expectedAdvance);
  });
});
