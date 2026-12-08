const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
const { PAYMENT_STATUS } = require('../purchasePayment/purchasePayment.constant');

const idOf = (value) => String((value && value._id) || value || '');

/** Return the reason a DP request cannot be cancelled from its PO/SPK. */
const cancellationBlockReason = ({ request, voucher, order, hasBill = false, wasPaid = false }) => {
  if (request.kind !== PAYMENT_REQUEST_KIND.DP) return 'Payment request ini bukan DP';
  if (request.status === PAYMENT_REQUEST_STATUS.CANCELLED) return 'Payment request DP sudah dibatalkan';
  if (hasBill || order.items.some((item) => (item.billedQty || 0) > 0)) {
    return 'DP PO/SPK sudah dijadikan faktur dan tidak bisa dibatalkan';
  }
  if (wasPaid || request.status === PAYMENT_REQUEST_STATUS.PAID || (voucher && voucher.status === PAYMENT_STATUS.PAID)) {
    return 'DP PO/SPK sudah dibayar dan tidak bisa dibatalkan';
  }
  if ((request.advanceAppliedAmount || 0) > 0) return 'Uang muka sudah dipakai pada faktur. Batalkan alokasinya dahulu';
  if (request.status === PAYMENT_REQUEST_STATUS.PROCESSED && !voucher) {
    return 'Voucher pembayaran DP tidak ditemukan';
  }
  if (!voucher) return null;
  if (voucher.status === PAYMENT_STATUS.VOID) return 'Voucher DP sudah dibatalkan';
  if (
    voucher.paymentRequests.length !== 1 ||
    idOf(voucher.paymentRequests[0]) !== idOf(request._id) ||
    voucher.items.some((item) => item.kind !== PAYMENT_REQUEST_KIND.DP || idOf(item.paymentRequest) !== idOf(request._id))
  ) {
    return 'Voucher memuat pembayaran lain. Batalkan voucher secara terpisah';
  }
  return null;
};

/** A paid DP voucher cannot be voided through the general payment-voucher route either. */
const paidAdvanceVoucherBlockReason = (voucher, requests) =>
  voucher.status === PAYMENT_STATUS.PAID && requests.some((request) => request.kind === PAYMENT_REQUEST_KIND.DP)
    ? 'Voucher DP sudah dibayar dan tidak bisa dibatalkan'
    : null;

module.exports = { cancellationBlockReason, paidAdvanceVoucherBlockReason };
