/**
 * Pure state of the vouchers of a payment request (no mongoose, unit tested). A settlement may hold bills of several
 * vendors; the payment itself stays per vendor: one payment voucher (PV) per vendor, even from one request. Each line of
 * a settlement records the voucher that pays it (`voucher`), a down payment has the one voucher of the request.
 *
 * The request stays APPROVED while some line has no voucher yet, is PROCESSED once every line is on a voucher and
 * PAID once all those vouchers are paid.
 */
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/** Billing stage of a bill's PO lines, including bills created before PR metadata existed. */
const sourceStageOfBill = (bill, orders) => {
  if (!bill || !(bill.items || []).length) return null;
  const stages = (bill.items || []).map((item) => {
    const order = orders.get(String(idOf(item.purchaseOrder)));
    const orderItem = order && (order.items || []).find((line) => String(idOf(line)) === String(item.purchaseOrderItem));
    return orderItem && orderItem.schedule && orderItem.schedule.kind;
  });
  if (stages.some((stage) => !stage)) return null;
  return stages.every((stage) => stage === stages[0]) ? stages[0] : 'MIXED';
};

/** Lines of a request that no voucher holds yet, each with its vendor. */
const pendingLines = (request) => {
  if (request.kind === PAYMENT_REQUEST_KIND.DP || request.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
    return request.paymentVoucher
      ? []
      : [{
          vendor: idOf(request.vendor),
          amount: request.amount,
          purchaseOrder: idOf(request.purchaseOrder),
          saleReturn: idOf(request.saleReturn),
          dp: request.kind === PAYMENT_REQUEST_KIND.DP,
          refund: request.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND,
        }];
  }
  return (request.items || [])
    .filter((item) => !item.voucher)
    .map((item) => ({
      vendor: idOf(item.vendor) || idOf(request.vendor),
      bill: idOf(item.bill),
      amount: item.amount,
    }));
};

/** The vendors of a request, first the main one, each once. */
const vendorsOf = (request) => {
  const list = [
    idOf(request.vendor),
    ...(request.vendors || []).map(idOf),
    ...(request.items || []).map((i) => idOf(i.vendor)),
  ];
  return [...new Set(list.filter(Boolean).map(String))];
};

/** Ids of the vouchers that hold lines of the request. */
const voucherIdsOf = (request) => {
  const ids =
    [PAYMENT_REQUEST_KIND.DP, PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND].includes(request.kind)
      ? [idOf(request.paymentVoucher)]
      : (request.items || []).map((i) => idOf(i.voucher));
  return [...new Set(ids.filter(Boolean).map(String))];
};

/** Return a PR with one rejected/voided PV unlinked, preserving other vendors' vouchers. */
const withoutVoucher = (request, voucherId) => {
  const same = (value) => value && String(idOf(value)) === String(idOf(voucherId));
  const paymentVouchers = (request.paymentVouchers || []).filter((id) => !same(id));
  return {
    ...request,
    items: (request.items || []).map((item) => ({
      ...(typeof item.toObject === 'function' ? item.toObject() : item),
      voucher: same(item.voucher) ? null : item.voucher,
    })),
    paymentVouchers,
    paymentVoucher: same(request.paymentVoucher) ? paymentVouchers[0] || null : request.paymentVoucher,
  };
};

/**
 * Status of an approved request from its vouchers.
 * @param {Object} request - `{ kind, items, paymentVoucher }`
 * @param {Map<string, string>} voucherStatus - voucher id -> PAYMENT_STATUS (a voided voucher is not on the request any more)
 * @returns {string} PAYMENT_REQUEST_STATUS: APPROVED, PROCESSED or PAID
 */
const statusFromVouchers = (request, voucherStatus) => {
  if (pendingLines(request).length > 0) return PAYMENT_REQUEST_STATUS.APPROVED;
  const ids = voucherIdsOf(request);
  if (ids.length === 0) return PAYMENT_REQUEST_STATUS.APPROVED;
  return ids.every((id) => voucherStatus.get(id) === 'PAID')
    ? PAYMENT_REQUEST_STATUS.PAID
    : PAYMENT_REQUEST_STATUS.PROCESSED;
};

/**
 * Total of the request per vendor, with the voucher that pays it (null until issued).
 * @returns {Array<{vendor: string, amount: number, billCount: number, voucher: string|null}>}
 */
const vendorTotalsOf = (request) => {
  const totals = new Map();
  const add = (vendor, amount, voucher, isBill) => {
    const key = String(vendor);
    const row = totals.get(key) || { vendor: key, amount: 0, billCount: 0, voucher: voucher ? String(voucher) : null };
    row.amount = Math.round((row.amount + amount) * 100) / 100;
    if (isBill) row.billCount += 1;
    if (!voucher) row.voucher = null;
    totals.set(key, row);
  };
  if ([PAYMENT_REQUEST_KIND.DP, PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND].includes(request.kind))
    add(idOf(request.vendor), request.amount, idOf(request.paymentVoucher), false);
  else (request.items || []).forEach((i) => add(idOf(i.vendor) || idOf(request.vendor), i.amount, idOf(i.voucher), true));
  return [...totals.values()];
};

module.exports = {
  pendingLines,
  vendorsOf,
  voucherIdsOf,
  withoutVoucher,
  statusFromVouchers,
  vendorTotalsOf,
  sourceStageOfBill,
};
