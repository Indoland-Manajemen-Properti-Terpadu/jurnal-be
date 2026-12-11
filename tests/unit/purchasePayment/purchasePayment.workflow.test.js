const { PAYMENT_STATUS, isPayableVoucher } = require('../../../src/modules/purchasePayment/purchasePayment.constant');

describe('payment voucher payment gate', () => {
  test('an approved PV must be issued before money leaves the bank', () => {
    [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.PENDING_APPROVAL, PAYMENT_STATUS.APPROVED, PAYMENT_STATUS.REJECTED].forEach(
      (status) => expect(isPayableVoucher({ status, approvalRequired: true })).toBe(false)
    );
    expect(isPayableVoucher({ status: PAYMENT_STATUS.ISSUED, approvalRequired: true })).toBe(true);
  });

  test('historical issued PVs stored as DRAFT remain payable', () => {
    expect(isPayableVoucher({ status: PAYMENT_STATUS.DRAFT })).toBe(true);
    expect(isPayableVoucher({ status: PAYMENT_STATUS.PAID })).toBe(false);
    expect(isPayableVoucher({ status: PAYMENT_STATUS.VOID })).toBe(false);
  });
});
