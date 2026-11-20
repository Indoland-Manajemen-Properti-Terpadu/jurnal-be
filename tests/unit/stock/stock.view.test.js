const { buildBalanceRows, productsBelowMin, reconcile } = require('../../../src/modules/stock/stock.view');

const products = new Map([
  ['p1', { id: 'p1', name: 'Kertas A4', sku: 'K', unit: 'rim' }],
  ['p2', { id: 'p2', name: 'Map plastik', sku: 'M', unit: 'pcs' }],
]);

describe('stock.view', () => {
  test('a product row holds its quantity per warehouse and the combined average cost', () => {
    const rows = buildBalanceRows(
      [
        { product: 'p1', warehouse: 'w1', quantity: 50, value: 2800000 },
        { product: 'p1', warehouse: 'w2', quantity: 10, value: 560000 },
        { product: 'p2', warehouse: 'w1', quantity: 0, value: 0 },
      ],
      products
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'p1', quantities: { w1: 50, w2: 10 }, totalQty: 60, value: 3360000 });
    expect(rows[0].avgCost).toBe(56000);
  });

  test('a transfer between warehouses leaves the value of the product unchanged', () => {
    const before = buildBalanceRows([{ product: 'p1', warehouse: 'w1', quantity: 60, value: 3360000 }], products)[0];
    const after = buildBalanceRows(
      [
        { product: 'p1', warehouse: 'w1', quantity: 50, value: 2800000 },
        { product: 'p1', warehouse: 'w2', quantity: 10, value: 560000 },
      ],
      products
    )[0];
    expect(after.value).toBe(before.value);
    expect(after.avgCost).toBe(before.avgCost);
  });

  test('below minimum counts a product once, and ignores a minimum of 0', () => {
    const balances = [
      { product: 'p1', warehouse: 'w1', quantity: 3, value: 0 },
      { product: 'p1', warehouse: 'w2', quantity: 1, value: 0 },
    ];
    const mins = [
      { product: 'p1', warehouse: 'w1', minQty: 5 },
      { product: 'p1', warehouse: 'w2', minQty: 5 },
      { product: 'p2', warehouse: 'w1', minQty: 0 },
    ];
    expect([...productsBelowMin(balances, mins)]).toEqual(['p1']);
  });

  test('reconcile tolerates rounding, reports a real difference per account', () => {
    expect(reconcile([{ account: 'a', stockValue: 100.004, ledgerValue: 100 }], 2).matches).toBe(true);
    const off = reconcile(
      [
        { account: 'a', stockValue: 100, ledgerValue: 100 },
        { account: 'b', stockValue: 50, ledgerValue: 40 },
      ],
      2
    );
    expect(off.matches).toBe(false);
    expect(off.accounts[1]).toMatchObject({ difference: 10, matches: false });
    expect(off.stockValue).toBe(150);
  });
});
