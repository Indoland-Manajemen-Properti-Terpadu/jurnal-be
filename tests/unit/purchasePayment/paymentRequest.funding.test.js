const { fundingSummary, assertFundingAvailable } = require('../../../src/modules/purchasePayment/paymentRequest.funding');

const account = { _id: 'bank-1', accountNumber: '1-10001', name: 'Bank Operasional', amount: 1000000 };

test('shows the shortage for a payment request using site money precision', () => {
  expect(fundingSummary(account, 1250000.125, 3)).toEqual({
    account: { id: 'bank-1', accountNumber: '1-10001', name: 'Bank Operasional' },
    balance: 1000000,
    needed: 1250000.125,
    shortage: 250000.125,
    sufficient: false,
  });
  expect(() => assertFundingAvailable(account, 1250000.125, 3)).toThrow('Catat transfer dana terlebih dahulu');
});

test('allows a request covered by the selected account', () => {
  expect(assertFundingAvailable(account, 1000000, 0).sufficient).toBe(true);
});

test.each([0, -100])('a bank balance of %s reports a shortage and blocks submission/payment', (amount) => {
  const source = { ...account, amount };
  expect(fundingSummary(source, 50, 3)).toMatchObject({ balance: amount, shortage: 50 - amount, sufficient: false });
  expect(() => assertFundingAvailable(source, 50, 3)).toThrow('Catat transfer dana terlebih dahulu');
});
