const { receivablePaymentAmountExpression } = require('../../../src/modules/sale/sale.receivables.calc');

describe('receivablePaymentAmountExpression', () => {
  it('reduces receivables by the full payment while excluding overpayment', () => {
    expect(receivablePaymentAmountExpression()).toEqual({
      $max: [0, { $subtract: ['$amount', { $ifNull: ['$overpaymentAmount', 0] }] }],
    });
  });
});
