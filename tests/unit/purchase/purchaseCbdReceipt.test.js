const {
  isPrepaidPhysicalItem,
  prepaidValueOf,
  prepaidBasisOf,
} = require('../../../src/modules/goodsReceipt/goodsReceipt.cbd');
const { advanceToRecognize } = require('../../../src/modules/purchaseOrder/purchaseOrder.advance');

const order = (advanceType) => ({ termSnapshot: { advanceType } });

test('a zero-value physical CBD line is covered by the earlier advance invoice', () => {
  expect(isPrepaidPhysicalItem(order('full'), { amount: 0, billOnly: false })).toBe(true);
  expect(isPrepaidPhysicalItem(order('full'), { amount: 0, billOnly: true })).toBe(false);
  expect(isPrepaidPhysicalItem(order('partial'), { amount: 0, billOnly: false })).toBe(false);
  expect(isPrepaidPhysicalItem(order('full'), { amount: 100, billOnly: false })).toBe(false);
});

test('each partial CBD receipt recognizes its own commercial value and paid advance', () => {
  const cbd = {
    termSnapshot: { advanceType: 'full' },
    items: [
      { requestItem: 'r1', billOnly: true, amount: 200000, schedule: { kind: 'ADVANCE' } },
      { requestItem: 'r1', billOnly: false, amount: 0, quantity: 2, receivedQty: 1 },
    ],
  };
  const basis = prepaidBasisOf(cbd);
  expect(basis).toEqual({ total: 200000, received: 100000 });
  expect(prepaidValueOf(cbd, cbd.items[1], 1)).toBe(100000);
  const first = advanceToRecognize({
    posted: 200000,
    recognized: 0,
    receivableValue: basis.total,
    accruedValue: basis.received,
    complete: false,
  });
  expect(first).toBe(100000);
  cbd.items[1].receivedQty = 2;
  const lastBasis = prepaidBasisOf(cbd);
  expect(
    advanceToRecognize({
      posted: 200000,
      recognized: first,
      receivableValue: lastBasis.total,
      accruedValue: lastBasis.received,
      complete: true,
    })
  ).toBe(100000);
});

test('CBD receipt shares follow item prices, not physical quantities', () => {
  const cbd = {
    termSnapshot: { advanceType: 'full' },
    items: [
      { requestItem: 'a', billOnly: true, amount: 300000, schedule: { kind: 'ADVANCE' } },
      { requestItem: 'a', billOnly: false, amount: 0, quantity: 3, receivedQty: 1 },
      { requestItem: 'b', billOnly: true, amount: 100000, schedule: { kind: 'ADVANCE' } },
      { requestItem: 'b', billOnly: false, amount: 0, quantity: 1, receivedQty: 0 },
    ],
  };
  expect(prepaidBasisOf(cbd)).toEqual({ total: 400000, received: 100000 });
  expect(prepaidValueOf(cbd, cbd.items[1], 1)).toBe(100000);
  expect(prepaidValueOf(cbd, cbd.items[3], 1)).toBe(100000);
});
