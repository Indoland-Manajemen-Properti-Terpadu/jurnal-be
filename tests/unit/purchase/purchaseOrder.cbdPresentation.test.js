const { commercialItemsOf, cbdBillDisplayOf } = require('../../../src/modules/purchaseOrder/purchaseOrder.cbdPresentation');

const order = {
  isService: false,
  termSnapshot: { advanceType: 'full' },
  items: [
    {
      id: 'advance-1',
      requestItem: 'request-1',
      description: 'Kertas — Uang muka 100%',
      quantity: 1,
      unitPrice: 805000,
      amount: 805000,
      billedQty: 1,
      billOnly: true,
      schedule: { kind: 'ADVANCE' },
    },
    {
      id: 'physical-1',
      requestItem: 'request-1',
      description: 'Kertas',
      quantity: 35,
      unit: { name: 'pack' },
      unitPrice: 0,
      amount: 0,
      receivedQty: 10,
      billedQty: 0,
      billOnly: false,
      schedule: { kind: 'FULL' },
    },
  ],
};

test('CBD shows the contracted quantity and unit price once while retaining the billing source ID', () => {
  const [item] = commercialItemsOf(order, 2);
  expect(commercialItemsOf(order, 2)).toHaveLength(1);
  expect(item).toMatchObject({
    description: 'Kertas',
    quantity: 35,
    unitPrice: 23000,
    amount: 805000,
    receivedQty: 10,
    billedQty: 35,
    physicalItemId: 'physical-1',
    billingItemId: 'advance-1',
    billingQuantity: 1,
  });
  expect(cbdBillDisplayOf(order, order.items[0], 2)).toMatchObject({
    description: 'Kertas',
    quantity: 35,
    unitPrice: 23000,
    billingItemId: 'advance-1',
    billingQuantity: 1,
  });
});

test('non-CBD orders and unpaired CBD lines retain their original rows', () => {
  expect(commercialItemsOf({ ...order, termSnapshot: { advanceType: 'partial' } }, 2)).toHaveLength(2);
  expect(commercialItemsOf({ ...order, items: [order.items[0]] }, 2)).toHaveLength(1);
  expect(cbdBillDisplayOf({ ...order, items: [order.items[0]] }, order.items[0], 2)).toBeNull();
});
