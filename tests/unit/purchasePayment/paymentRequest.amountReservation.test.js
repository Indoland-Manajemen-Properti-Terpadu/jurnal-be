const {
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES,
} = require('../../../src/modules/purchasePayment/paymentRequest.constant');

describe('payment request amount reservation', () => {
  test('rejected requests release their bill amount while active requests keep holding it', () => {
    expect(PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES).toEqual([
      PAYMENT_REQUEST_STATUS.DRAFT,
      PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
      PAYMENT_REQUEST_STATUS.APPROVED,
      PAYMENT_REQUEST_STATUS.PROCESSED,
    ]);
    expect(PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES).not.toContain(PAYMENT_REQUEST_STATUS.REJECTED);
  });
});
