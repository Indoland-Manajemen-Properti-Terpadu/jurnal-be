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
    const reasons = deactivationReasons({
      isDefault: true,
      stockedProducts: 3,
      openPurchaseOrders: 2,
      openTransfers: [{ id: 't1', number: 'PDH/2026/11/0002' }],
    });
    expect(reasons.map((r) => r.code)).toEqual(['IS_DEFAULT', 'HAS_STOCK', 'OPEN_PO', 'OPEN_TRANSFER']);
  });

  test('the stock reason carries its value as a money field, never inside the message', () => {
    const [reason] = deactivationReasons({ isDefault: false, stockedProducts: 3, stockedValue: 1250000 });
    expect(reason).toMatchObject({ code: 'HAS_STOCK', count: 3, inventoryValue: 1250000 });
    expect(reason.message).not.toMatch(/1\.?250/);
    // without a value (a caller that does not know it) the field is absent, not zero
    expect(deactivationReasons({ isDefault: false, stockedProducts: 3 })[0]).not.toHaveProperty('inventoryValue');
  });

  test('changed fields report only what differs', () => {
    expect(changedFields({ name: 'A', city: 'X' }, { name: 'B', city: 'X' }, ['name', 'city'])).toEqual([
      { field: 'name', from: 'A', to: 'B' },
    ]);
    expect(changedFields({}, { name: 'B' }, ['name', 'city'])).toEqual([{ field: 'name', from: null, to: 'B' }]);
  });

  it('names the transfers that wait for approval, with a link target for each', () => {
    const reasons = deactivationReasons({
      isDefault: false,
      stockedProducts: 0,
      openTransfers: [
        { id: 't1', number: 'PDH/2026/11/0002' },
        { id: 't2', number: 'PDH/2026/11/0003' },
      ],
    });
    expect(reasons).toHaveLength(1);
    expect(reasons[0].code).toBe('OPEN_TRANSFER');
    expect(reasons[0].count).toBe(2);
    expect(reasons[0].message).toMatch(/menunggu persetujuan \(PDH\/2026\/11\/0002, PDH\/2026\/11\/0003\)/);
    expect(reasons[0].transfers.map((t) => t.id)).toEqual(['t1', 't2']);
  });
});
