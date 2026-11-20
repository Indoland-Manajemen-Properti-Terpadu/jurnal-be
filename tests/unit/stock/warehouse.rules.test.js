const {
  nextCode,
  stockStatus,
  combinedAverageCosts,
  deactivationReasons,
  changedFields,
  stockValue,
} = require('../../../src/modules/warehouse/warehouse.rules');

describe('warehouse.rules', () => {
  test('next code is one above the highest GDG number and pads to three digits', () => {
    expect(nextCode([])).toBe('GDG-001');
    expect(nextCode(['GDG-001', 'GDG-004', 'GDG-002'])).toBe('GDG-005');
    expect(nextCode(['GDG-UTAMA', 'X-9'])).toBe('GDG-001');
  });

  test('stock status: empty beats low, low is below the minimum, safe otherwise', () => {
    expect(stockStatus(0, 5)).toBe('habis');
    expect(stockStatus(4, 5)).toBe('di_bawah_minimum');
    expect(stockStatus(5, 5)).toBe('aman');
    expect(stockStatus(10, 0)).toBe('aman');
  });

  test('average cost is combined over all warehouses, so a transfer keeps the value', () => {
    const avg = combinedAverageCosts([
      { product: 'p1', quantity: 10, value: 500 },
      { product: 'p1', quantity: 30, value: 2000 },
      { product: 'p2', quantity: 0, value: 0 },
    ]);
    expect(avg.get('p1')).toBe(62.5);
    expect(avg.get('p2')).toBe(0);
    // 10 here + 30 there at 62.5 is worth the same as before the move
    expect(stockValue(10, avg.get('p1')) + stockValue(30, avg.get('p1'))).toBe(2500);
  });

  test('deactivation lists every reason at once', () => {
    expect(deactivationReasons({ isDefault: false, stockedProducts: 0 })).toEqual([]);
    const reasons = deactivationReasons({ isDefault: true, stockedProducts: 3, openPurchaseOrders: 2, openTransfers: 1 });
    expect(reasons.map((r) => r.code)).toEqual(['DEFAULT', 'HAS_STOCK', 'OPEN_PURCHASE_ORDER', 'OPEN_TRANSFER']);
  });

  test('changed fields report only what differs', () => {
    expect(changedFields({ name: 'A', city: 'X' }, { name: 'B', city: 'X' }, ['name', 'city'])).toEqual([
      { field: 'name', from: 'A', to: 'B' },
    ]);
    expect(changedFields({}, { name: 'B' }, ['name', 'city'])).toEqual([{ field: 'name', from: null, to: 'B' }]);
  });
});
