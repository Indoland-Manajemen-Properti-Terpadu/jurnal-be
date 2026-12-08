const {
  cancellationBlockReason,
  paidAdvanceVoucherBlockReason,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.advanceCancellation.rules');

const request = { _id: 'request-1', kind: 'DP', status: 'APPROVED', advanceAppliedAmount: 0 };
const order = { items: [{ receivedQty: 0, billedQty: 0 }] };
const voucher = {
  _id: 'voucher-1',
  status: 'DRAFT',
  paymentRequests: ['request-1'],
  items: [{ kind: 'DP', paymentRequest: 'request-1' }],
};

describe('cancelling a PO/SPK down payment', () => {
  test('allows an unbilled, unpaid request with or without an unpaid voucher', () => {
    expect(cancellationBlockReason({ request, voucher, order })).toBeNull();
    expect(cancellationBlockReason({ request, voucher: null, order })).toBeNull();
  });

  test('rejects a repeated cancellation', () => {
    expect(cancellationBlockReason({ request: { ...request, status: 'CANCELLED' }, voucher: null, order })).toMatch(
      /sudah dibatalkan/
    );
  });

  test('rejects a DP as soon as its PO/SPK has a faktur, even if the bill is later voided', () => {
    expect(cancellationBlockReason({ request, voucher: null, order, hasBill: true })).toMatch(/dijadikan faktur/);
    expect(
      cancellationBlockReason({ request, voucher: null, order: { items: [{ receivedQty: 0, billedQty: 1 }] } })
    ).toMatch(/dijadikan faktur/);
  });

  test('rejects a paid DP, including one whose paid voucher was later voided', () => {
    expect(cancellationBlockReason({ request: { ...request, status: 'PAID' }, voucher, order })).toMatch(/sudah dibayar/);
    expect(cancellationBlockReason({ request, voucher: { ...voucher, status: 'PAID' }, order })).toMatch(/sudah dibayar/);
    expect(cancellationBlockReason({ request, voucher: null, order, wasPaid: true })).toMatch(/sudah dibayar/);
  });

  test('rejects voiding a paid voucher that contains any DP', () => {
    expect(paidAdvanceVoucherBlockReason({ status: 'PAID' }, [{ kind: 'SETTLEMENT' }, { kind: 'DP' }])).toMatch(
      /sudah dibayar/
    );
    expect(paidAdvanceVoucherBlockReason({ status: 'DRAFT' }, [{ kind: 'DP' }])).toBeNull();
    expect(paidAdvanceVoucherBlockReason({ status: 'PAID' }, [{ kind: 'SETTLEMENT' }])).toBeNull();
  });

  test('rejects an advance already applied to a bill', () => {
    expect(cancellationBlockReason({ request: { ...request, advanceAppliedAmount: 100 }, voucher, order })).toMatch(
      /dipakai pada faktur/
    );
  });

  test('rejects a shared voucher so another payment is not reversed', () => {
    expect(
      cancellationBlockReason({
        request,
        voucher: { ...voucher, paymentRequests: ['request-1', 'request-2'] },
        order,
      })
    ).toMatch(/pembayaran lain/);
  });
});
