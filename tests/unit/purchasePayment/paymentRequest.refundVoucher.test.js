const {
  pendingLines,
  voucherIdsOf,
  statusFromVouchers,
  withoutVoucher,
  vendorTotalsOf,
} = require('../../../src/modules/purchasePayment/paymentRequest.vouchers');

describe('refund credit through Payment Request and Payment Voucher', () => {
  const request = {
    kind: 'SALE_RETURN_REFUND',
    vendor: 'customer-1',
    saleReturn: 'return-1',
    amount: 1000,
    paymentVoucher: null,
    paymentVouchers: [],
    items: [],
  };

  test('one refund request creates exactly one voucher line against its source return', () => {
    expect(pendingLines(request)).toEqual([
      {
        vendor: 'customer-1',
        amount: 1000,
        purchaseOrder: null,
        saleReturn: 'return-1',
        dp: false,
        refund: true,
      },
    ]);
    expect(vendorTotalsOf(request)).toEqual([{ vendor: 'customer-1', amount: 1000, billCount: 0, voucher: null }]);
  });

  test('a voucher holds the credit until paid and a voided voucher restores the PR', () => {
    const withVoucher = { ...request, paymentVoucher: 'voucher-1', paymentVouchers: ['voucher-1'] };
    expect(pendingLines(withVoucher)).toEqual([]);
    expect(voucherIdsOf(withVoucher)).toEqual(['voucher-1']);
    expect(statusFromVouchers(withVoucher, new Map([['voucher-1', 'ISSUED']]))).toBe('PROCESSED');
    expect(statusFromVouchers(withVoucher, new Map([['voucher-1', 'PAID']]))).toBe('PAID');
    const released = withoutVoucher(withVoucher, 'voucher-1');
    expect(released.paymentVoucher).toBeNull();
    expect(statusFromVouchers(released, new Map())).toBe('APPROVED');
  });
});
