/**
 * Pure state of the down payment (DP) of an order (no mongoose, unit tested): what was billed and paid for it, and
 * whether a FPB/BAPP may be recorded yet. Nothing is received before the DP is paid; old goods POs with
 * physical quantity split into billing lines remain blocked even after the DP is paid.
 *
 * Two kinds of DP:
 *   - `BILL`: a partial DP with progress terms is its own order line (`ADVANCE`), billed from the order (faktur DP),
 *     then paid with a payment request (pelunasan) and a payment voucher. Paid = every DP line is billed and every
 *     bill holding it is paid in full;
 *   - `REQUEST`: any other DP (CBD, DP with one bill or recurring billing) is paid with a DP payment request before
 *     anything is billed. Paid = the paid DP requests reach the DP of the order.
 */
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { BILL_STATUS, BILL_STATUS_LABEL } = require('../purchaseBill/purchaseBill.constant');
const {
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_STATUS_LABEL,
  PAYMENT_REQUEST_KIND,
} = require('../purchasePayment/paymentRequest.constant');
const { PAYMENT_STATUS, PAYMENT_STATUS_LABEL } = require('../purchasePayment/purchasePayment.constant');
const { round } = require('../../utils/math');
const { goodsReceiptBlockReason } = require('./purchaseOrder.receipt');

const ADVANCE_MODE = { BILL: 'BILL', REQUEST: 'REQUEST' };

/** What to do next for the DP, for the hint on the order. */
const ADVANCE_STEP = {
  CREATE_BILL: 'CREATE_BILL',
  VERIFY_BILL: 'VERIFY_BILL',
  CREATE_REQUEST: 'CREATE_REQUEST',
  SUBMIT_REQUEST: 'SUBMIT_REQUEST',
  APPROVE_REQUEST: 'APPROVE_REQUEST',
  CREATE_VOUCHER: 'CREATE_VOUCHER',
  PAY_VOUCHER: 'PAY_VOUCHER',
  PAID: 'PAID',
};

const ADVANCE_STEP_LABEL = {
  [ADVANCE_STEP.CREATE_BILL]: 'Catat faktur DP',
  [ADVANCE_STEP.VERIFY_BILL]: 'Verifikasi faktur DP',
  [ADVANCE_STEP.CREATE_REQUEST]: 'Ajukan payment request DP',
  [ADVANCE_STEP.SUBMIT_REQUEST]: 'Lengkapi dan ajukan payment request DP',
  [ADVANCE_STEP.APPROVE_REQUEST]: 'Payment request DP menunggu approval',
  [ADVANCE_STEP.CREATE_VOUCHER]: 'Terbitkan payment voucher DP',
  [ADVANCE_STEP.PAY_VOUCHER]: 'Bayar payment voucher DP',
  [ADVANCE_STEP.PAID]: 'DP sudah dibayar',
};

/** A faktur DP is paid like any bill: the payment request is a settlement of that faktur, not a DP request. */
const BILL_MODE_STEP_LABEL = {
  [ADVANCE_STEP.CREATE_REQUEST]: 'Ajukan payment request pelunasan faktur DP',
  [ADVANCE_STEP.SUBMIT_REQUEST]: 'Lengkapi dan ajukan payment request pelunasan faktur DP',
  [ADVANCE_STEP.APPROVE_REQUEST]: 'Payment request pelunasan faktur DP menunggu approval',
};

const stepLabelOf = (step, mode) => (mode === ADVANCE_MODE.BILL && BILL_MODE_STEP_LABEL[step]) || ADVANCE_STEP_LABEL[step];

const key = (value) => String((value && value._id) || value || '');
const QTY = 4;
const done = (part, whole) => round(part || 0, QTY) >= round(whole || 0, QTY);
const DEAD_REQUESTS = [PAYMENT_REQUEST_STATUS.CANCELLED, PAYMENT_REQUEST_STATUS.REJECTED];

/** DP lines of an order (`ADVANCE`, made from a partial DP with progress terms). */
const advanceLinesOf = (order) => (order.items || []).filter((i) => i.schedule && i.schedule.kind === SCHEDULE_KIND.ADVANCE);

const stepOf = ({ mode, bills, requests, vouchers, billed, paid }) => {
  if (paid) return ADVANCE_STEP.PAID;
  if (mode === ADVANCE_MODE.BILL) {
    if (!billed) return ADVANCE_STEP.CREATE_BILL;
    if (bills.some((b) => b.status === BILL_STATUS.DRAFT)) return ADVANCE_STEP.VERIFY_BILL;
  }
  const live = requests.filter((r) => !DEAD_REQUESTS.includes(r.status));
  if (live.length === 0) return ADVANCE_STEP.CREATE_REQUEST;
  if (live.some((r) => r.status === PAYMENT_REQUEST_STATUS.DRAFT)) return ADVANCE_STEP.SUBMIT_REQUEST;
  if (live.some((r) => r.status === PAYMENT_REQUEST_STATUS.PENDING_APPROVAL)) {
    return ADVANCE_STEP.APPROVE_REQUEST;
  }
  if (live.some((r) => r.status === PAYMENT_REQUEST_STATUS.APPROVED)) return ADVANCE_STEP.CREATE_VOUCHER;
  if (vouchers.some((v) => v.status === PAYMENT_STATUS.DRAFT)) return ADVANCE_STEP.PAY_VOUCHER;
  // what was asked is paid but does not cover the DP yet
  return ADVANCE_STEP.CREATE_REQUEST;
};

/**
 * @param {Object} order - `{ _id, advanceAmount, items: [{ _id, quantity, billedQty, schedule }] }`
 * @param {Object} related - documents of the order (void bills and vouchers are skipped):
 * @param {Array<Object>} related.bills - bills with lines of the order:
 *   `{ _id, transactionNumber, status, total, remainingAmount, items: [{ purchaseOrder, purchaseOrderItem, amount,
 *   discountAmount, taxAmount }] }`
 * @param {Array<Object>} related.requests - payment requests of those bills or DP requests of the order:
 *   `{ _id, transactionNumber, kind, status, amount, purchaseOrder, items: [{ bill, amount }], paymentVoucher }`
 * @param {Array<Object>} related.vouchers - vouchers of those requests: `{ _id, transactionNumber, status, paidAt }`
 * @param {number} [precision=2]
 * @returns {Object|null} `null` when the order has no DP
 */
const advanceStateOf = (order, { bills = [], requests = [], vouchers = [] } = {}, precision = 2) => {
  const goodsBlockReason = goodsReceiptBlockReason(order);
  const orderKey = key(order);
  const lines = advanceLinesOf(order);
  const mode = lines.length > 0 ? ADVANCE_MODE.BILL : ADVANCE_MODE.REQUEST;
  if (mode === ADVANCE_MODE.REQUEST && !((order.advanceAmount || 0) > 0)) return null;

  const lineKeys = new Set(lines.map(key));
  const liveBills = bills.filter((b) => b.status !== BILL_STATUS.VOID);
  // the bills holding a DP line of this order, with what they hold of it (with tax)
  const dpBills = liveBills
    .map((bill) => {
      const own = (bill.items || []).filter(
        (l) => key(l.purchaseOrder) === orderKey && lineKeys.has(key(l.purchaseOrderItem))
      );
      const amount = own.reduce((sum, l) => sum + (l.amount || 0) - (l.discountAmount || 0) + (l.taxAmount || 0), 0);
      return { bill, held: own.length > 0, amount: round(amount, precision) };
    })
    .filter((b) => b.held);
  const billKeys = new Set(dpBills.map((b) => key(b.bill)));

  const ownRequests = requests.filter((r) =>
    mode === ADVANCE_MODE.BILL
      ? r.kind !== PAYMENT_REQUEST_KIND.DP && (r.items || []).some((i) => billKeys.has(key(i.bill)))
      : r.kind === PAYMENT_REQUEST_KIND.DP && key(r.purchaseOrder) === orderKey
  );
  const voucherKeys = new Set(ownRequests.map((r) => key(r.paymentVoucher)).filter(Boolean));
  const ownVouchers = vouchers.filter((v) => voucherKeys.has(key(v)) && v.status !== PAYMENT_STATUS.VOID);

  let billed = true;
  let paid;
  let paidAmount;
  if (mode === ADVANCE_MODE.BILL) {
    billed = lines.every((l) => done(l.billedQty, l.quantity));
    paid = billed && dpBills.length > 0 && dpBills.every((b) => b.bill.status === BILL_STATUS.PAID);
    // what is paid of the DP: each bill's share of what was paid of it
    paidAmount = dpBills.reduce((sum, b) => {
      const total = b.bill.total || 0;
      if (!(total > 0)) return sum;
      const settled = Math.max(total - (b.bill.remainingAmount || 0), 0);
      return sum + (b.amount * settled) / total;
    }, 0);
  } else {
    paidAmount = ownRequests
      .filter((r) => r.status === PAYMENT_REQUEST_STATUS.PAID)
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    paid = round(paidAmount, precision) >= round(order.advanceAmount || 0, precision);
  }
  const amount =
    mode === ADVANCE_MODE.BILL && billed
      ? dpBills.reduce((sum, b) => sum + b.amount, 0)
      : order.advanceAmount || dpBills.reduce((sum, b) => sum + b.amount, 0);

  const step = stepOf({
    mode,
    bills: dpBills.map((b) => b.bill),
    requests: ownRequests,
    vouchers: ownVouchers,
    billed,
    paid,
  });
  return {
    mode,
    amount: round(amount, precision),
    paidAmount: round(Math.min(paidAmount, amount || paidAmount), precision),
    billed,
    paid,
    // faktur DP on Uang Muka Pembelian: posted by verified DP bills, moved to the cost by receipts, still held
    postedAmount: round(order.advancePostedAmount || 0, precision),
    recognizedAmount: round(order.advanceRecognizedAmount || 0, precision),
    heldAmount: round(Math.max((order.advancePostedAmount || 0) - (order.advanceRecognizedAmount || 0), 0), precision),
    step,
    stepLabel: stepLabelOf(step, mode),
    // the payment request that pays the DP: a settlement of the faktur DP (BILL) or a DP request of the order
    requestKind: mode === ADVANCE_MODE.BILL ? PAYMENT_REQUEST_KIND.SETTLEMENT : PAYMENT_REQUEST_KIND.DP,
    // the button "Catat faktur DP": DP lines still to bill
    canCreateBill: mode === ADVANCE_MODE.BILL && !billed,
    receiptAllowed: paid && !goodsBlockReason,
    receiptBlockReason:
      goodsBlockReason ||
      (paid
        ? null
        : `FPB/BAPP baru bisa dicatat setelah ${
            mode === ADVANCE_MODE.BILL ? 'faktur DP' : 'uang muka (DP)'
          } PO/SPK ini dibayar (${stepLabelOf(step, mode).toLowerCase()})`),
    bills: dpBills.map(({ bill, amount: held }) => ({
      id: key(bill),
      transactionNumber: bill.transactionNumber,
      status: bill.status,
      statusLabel: BILL_STATUS_LABEL[bill.status] || bill.status,
      amount: held,
      total: round(bill.total || 0, precision),
      remainingAmount: round(bill.remainingAmount || 0, precision),
    })),
    paymentRequests: ownRequests.map((r) => ({
      id: key(r),
      transactionNumber: r.transactionNumber,
      kind: r.kind,
      status: r.status,
      statusLabel: PAYMENT_REQUEST_STATUS_LABEL[r.status] || r.status,
      amount: round(r.amount || 0, precision),
      paymentVoucher: r.paymentVoucher ? key(r.paymentVoucher) : null,
    })),
    paymentVouchers: ownVouchers.map((v) => ({
      id: key(v),
      transactionNumber: v.transactionNumber,
      status: v.status,
      statusLabel: PAYMENT_STATUS_LABEL[v.status] || v.status,
      paidAt: v.paidAt || null,
    })),
  };
};

/**
 * How much of the down payment a receipt moves from Uang Muka Pembelian to the cost of what it received: the order's
 * DP in proportion to what is received of the receivable lines so far, less what earlier receipts moved. The receipt
 * that completes the order takes the rest, so the order's DP is used up exactly.
 * @param {Object} data
 * @param {number} data.posted - DP debited to Uang Muka Pembelian by verified DP bills (`advancePostedAmount`)
 * @param {number} data.recognized - DP already moved by earlier receipts (`advanceRecognizedAmount`)
 * @param {number} data.receivableValue - value of the receivable lines of the order (amount + freight)
 * @param {number} data.accruedValue - value received of them so far, this receipt included
 * @param {boolean} data.complete - every receivable line is fully received
 * @param {number} [precision=2]
 * @returns {number}
 */
const advanceToRecognize = ({ posted, recognized = 0, receivableValue, accruedValue, complete }, precision = 2) => {
  if (!((posted || 0) > 0)) return 0;
  let target = posted;
  if (!complete) {
    target =
      receivableValue > 0 ? round((posted * Math.min(accruedValue, receivableValue)) / receivableValue, precision) : 0;
  }
  return Math.max(0, round(target - (recognized || 0), precision));
};

module.exports = { advanceToRecognize, ADVANCE_MODE, ADVANCE_STEP, ADVANCE_STEP_LABEL, advanceLinesOf, advanceStateOf };
