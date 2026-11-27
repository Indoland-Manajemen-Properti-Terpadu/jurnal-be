const { reorderBlockReasonOf, reorderItemsOf } = require('../../../src/modules/purchaseOrder/purchaseOrder.reorderRules');
const { BILLING_SPLIT } = require('../../../src/modules/paymentTerm/paymentTerm.constant');

const source = {
  status: 'COMPLETED',
  items: [
    { _id: 'item-1', description: 'Tinta', quantity: 4, unitPrice: 100, receivedQty: 4, billedQty: 4 },
    { _id: 'item-2', description: 'Kertas', quantity: 2, unitPrice: 50, receivedQty: 2, billedQty: 2 },
  ],
};

describe('pesan ulang PO/SPK', () => {
  test('hanya pesanan selesai tanpa kontrak bertermin yang dapat menjadi sumber', () => {
    expect(reorderBlockReasonOf(source)).toBeNull();
    expect(reorderBlockReasonOf({ ...source, status: 'WAITING_RECEIPT' })).toMatch(/selesai/i);
    expect(reorderBlockReasonOf({ ...source, termSnapshot: { billingSplit: BILLING_SPLIT.MILESTONE } })).toMatch(
      /bertermin/i
    );
  });

  test('membuat baris baru dari item sumber dan melewati item berqty nol', () => {
    const items = reorderItemsOf(source, [
      { sourceItemId: 'item-1', quantity: 3, unitPrice: 125 },
      { sourceItemId: 'item-2', quantity: 0, unitPrice: 50 },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      reorderSourceItem: 'item-1',
      previousUnitPrice: 100,
      quantity: 3,
      unitPrice: 125,
      schedule: { kind: 'FULL' },
    });
    expect(items[0]).not.toHaveProperty('receivedQty');
    expect(items[0]).not.toHaveProperty('billedQty');
  });

  test('menolak item asing, duplikat, dan pilihan tanpa qty', () => {
    expect(() => reorderItemsOf(source, [{ sourceItemId: 'foreign', quantity: 1, unitPrice: 10 }])).toThrow(/sumber/i);
    expect(() =>
      reorderItemsOf(source, [
        { sourceItemId: 'item-1', quantity: 1, unitPrice: 100 },
        { sourceItemId: 'item-1', quantity: 1, unitPrice: 100 },
      ])
    ).toThrow(/duplikat/i);
    expect(() => reorderItemsOf(source, [{ sourceItemId: 'item-1', quantity: 0, unitPrice: 100 }])).toThrow(/minimal/i);
  });
});
