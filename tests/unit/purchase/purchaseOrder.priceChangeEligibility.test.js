const {
  advanceOnlyPriceChangeEligible,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.priceChangeEligibility');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');
const { advanceAmountOfPriced } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

const order = (advanceType, overrides = {}) => ({
  status: 'WAITING_ADVANCE',
  isService: false,
  termSnapshot: { advanceType, billingSplit: 'single' },
  items: [
    { billOnly: true, quantity: 1, billedQty: 0, unitPrice: 3000000, schedule: { kind: 'ADVANCE' } },
    { billOnly: false, quantity: 50, billedQty: 0, unitPrice: 0, schedule: { kind: 'FULL' } },
  ],
  ...overrides,
});

test('repricing the CBD advance line updates the full down payment and PO total before billing', () => {
  const cbd = order('full');
  const priced = calculatePurchaseTotals({
    items: cbd.items.map((item, index) => ({ ...item, unitPrice: index === 0 ? 3250000 : 0, taxRate: 11 })),
  });
  expect(priced.total).toBe(3607500);
  expect(advanceAmountOfPriced(priced, cbd.termSnapshot)).toBe(3607500);
});

test('only an open full-advance goods order allows price change from an advance-only bill', () => {
  expect(advanceOnlyPriceChangeEligible(order('full'))).toBe(true);
  expect(advanceOnlyPriceChangeEligible(order('partial'))).toBe(false);
  expect(advanceOnlyPriceChangeEligible(order('full', { status: 'VOID' }))).toBe(false);
  expect(advanceOnlyPriceChangeEligible(order('full', { isService: true }))).toBe(false);
  expect(
    advanceOnlyPriceChangeEligible(order('full', { termSnapshot: { advanceType: 'full', billingSplit: 'milestone' } }))
  ).toBe(false);
  expect(advanceOnlyPriceChangeEligible(order('full', { items: [{ ...order('full').items[0], billedQty: 1 }] }))).toBe(
    false
  );
});
