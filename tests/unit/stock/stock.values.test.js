const { omitValueFields } = require('../../../src/modules/stock/stock.values');

describe('omitValueFields', () => {
  test('removes the money fields at any depth and keeps quantities', () => {
    const body = {
      precision: 2,
      summary: { itemCount: 3, inventoryValue: 1000, belowMinCount: 1 },
      rows: [{ name: 'Kertas', quantity: 10, avgCost: 56000, value: 560000, nested: { unitCost: 1, qty: 2 } }],
      totals: { count: 4, inValue: 5, outValue: 6, inQty: 7 },
      reconciliation: { matches: true, stockValue: 1, ledgerValue: 1, accounts: [{ difference: 0 }] },
    };
    expect(omitValueFields(body)).toEqual({
      precision: 2,
      summary: { itemCount: 3, belowMinCount: 1 },
      rows: [{ name: 'Kertas', quantity: 10, nested: { qty: 2 } }],
      totals: { count: 4, inQty: 7 },
    });
  });

  test('a removed field is absent, not zero', () => {
    const out = omitValueFields({ inventoryValue: 0, quantity: 0 });
    expect('inventoryValue' in out).toBe(false);
    expect(out.quantity).toBe(0);
  });

  test('keeps dates, null and primitives, and does not change the input', () => {
    const date = new Date('2026-11-23');
    const input = { date, note: null, value: 5, list: [1, 'a'] };
    const out = omitValueFields(input);
    expect(out.date).toBe(date);
    expect(out).toEqual({ date, note: null, list: [1, 'a'] });
    expect(input.value).toBe(5);
  });
});
