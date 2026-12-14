const {
  pendingLines,
  statusFromVouchers,
  vendorTotalsOf,
} = require('../../../src/modules/purchasePayment/paymentRequest.vouchers');
const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../../../src/modules/purchasePayment/paymentRequest.constant');

describe('Cash Advance payment request voucher lines', () => {
  test.each([PAYMENT_REQUEST_KIND.CASH_ADVANCE, PAYMENT_REQUEST_KIND.REIMBURSEMENT])(
    'creates one direct voucher line for %s without a vendor bill',
    (kind) => {
      const request = {
        kind,
        vendor: 'employee-contact',
        cashAdvance: 'cash-advance-id',
        amount: 250,
        paymentVoucher: null,
        paymentVouchers: [],
        items: [],
      };

      expect(pendingLines(request)).toEqual([
        { vendor: 'employee-contact', amount: 250, cashAdvance: 'cash-advance-id', direct: true },
      ]);
      expect(vendorTotalsOf(request)).toEqual([
        { vendor: 'employee-contact', amount: 250, billCount: 0, voucher: null },
      ]);
      expect(statusFromVouchers(request, new Map())).toBe(PAYMENT_REQUEST_STATUS.APPROVED);
    }
  );

  test('marks a direct request paid only when its linked voucher is paid', () => {
    const request = {
      kind: PAYMENT_REQUEST_KIND.CASH_ADVANCE,
      vendor: 'employee-contact',
      amount: 250,
      paymentVoucher: 'voucher-1',
      items: [],
    };
    expect(statusFromVouchers(request, new Map([['voucher-1', 'DRAFT']]))).toBe(PAYMENT_REQUEST_STATUS.PROCESSED);
    expect(statusFromVouchers(request, new Map([['voucher-1', 'PAID']]))).toBe(PAYMENT_REQUEST_STATUS.PAID);
  });
});
