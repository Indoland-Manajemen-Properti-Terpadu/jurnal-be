const { isPrepaidPhysicalItem } = require('../../../src/modules/goodsReceipt/goodsReceipt.cbd');

const order = (advanceType) => ({ termSnapshot: { advanceType } });

test('a zero-value physical CBD line is covered by the earlier advance invoice', () => {
  expect(isPrepaidPhysicalItem(order('full'), { amount: 0, billOnly: false })).toBe(true);
  expect(isPrepaidPhysicalItem(order('full'), { amount: 0, billOnly: true })).toBe(false);
  expect(isPrepaidPhysicalItem(order('partial'), { amount: 0, billOnly: false })).toBe(false);
  expect(isPrepaidPhysicalItem(order('full'), { amount: 100, billOnly: false })).toBe(false);
});
