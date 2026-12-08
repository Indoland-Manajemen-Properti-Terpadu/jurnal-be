/**
 * Pure status of a purchase order (no mongoose, unit tested), from its lines, down payment, bills and payments:
 *   - an order whose DP is not paid yet and has nothing received or billed is WAITING_ADVANCE;
 *   - an order with receipts (`withReceipt`) is WAITING_RECEIPT until something is received, PARTIAL_RECEIVED until
 *     every receivable line is received, then RECEIVED;
 *   - an order without receipts is WAITING_BILL until every line is billed, then BILLED;
 *   - either is fully billed and settled: COMPLETED, or MAINTENANCE while its retention is not released and paid.
 * Bill-only lines (the down payment line, shipping) are never received, only billed. CLOSED and VOID are kept.
 * Sending the order to the vendor is not a status.
 */
const { PO_STATUS, SPK_ITEM_STATUS, SPK_ITEM_STATUS_LABEL, REORDER_INVALID_STATUSES } = require('./purchaseOrder.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { round } = require('../../utils/math');
const { GR_STATUS } = require('../goodsReceipt/goodsReceipt.constant');

const done = (part, whole) => round(part || 0, 4) >= round(whole || 0, 4);

const isAdvanceLine = (item) => !!(item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE);

/** Whether a line is billed without a receipt: the down payment line and extra costs such as shipping. */
const isBillOnly = (item) => !!item.billOnly || isAdvanceLine(item);

/** Lines of the order that are received with a FPB/BAPP. */
const receivableLines = (order) => (order.items || []).filter((i) => !isBillOnly(i));

/** Something was received or billed of the goods/services (the DP and extra cost lines do not count). */
const hasProgress = (order) => receivableLines(order).some((i) => (i.receivedQty || 0) > 0 || (i.billedQty || 0) > 0);

/** Status of a new order: waiting for its DP when it has one, else for the goods/services or the bills. */
const initialOrderStatus = (order) => {
  const hasAdvance = (order.advanceAmount || 0) > 0 || (order.items || []).some(isAdvanceLine);
  if (hasAdvance) return PO_STATUS.WAITING_ADVANCE;
  return order.withReceipt === false ? PO_STATUS.WAITING_BILL : PO_STATUS.WAITING_RECEIPT;
};

/**
 * @param {Object} order - `{ status, withReceipt, items: [{ quantity, receivedQty, billedQty, clearedQty, schedule }] }`
 * @param {Object} [context]
 * @param {boolean} [context.billsSettled] - every bill of the order is paid (or credited) in full
 * @param {boolean} [context.retentionOpen] - retention is still held, or its release is not paid yet
 * @param {boolean} [context.advancePending] - the order has a DP that is not paid yet
 * @returns {string} PO_STATUS
 */
const deriveOrderStatus = (order, { billsSettled = false, retentionOpen = false, advancePending = false } = {}) => {
  if ([PO_STATUS.CLOSED, PO_STATUS.VOID, ...REORDER_INVALID_STATUSES].includes(order.status)) return order.status;
  const items = order.items || [];
  const allBilled = items.length > 0 && items.every((i) => done(i.clearedQty, i.quantity));
  if (allBilled && billsSettled) return retentionOpen ? PO_STATUS.MAINTENANCE : PO_STATUS.COMPLETED;
  if (advancePending && !hasProgress(order)) return PO_STATUS.WAITING_ADVANCE;
  if (order.withReceipt === false) return allBilled ? PO_STATUS.BILLED : PO_STATUS.WAITING_BILL;

  const lines = receivableLines(order);
  if (lines.length === 0) return allBilled ? PO_STATUS.BILLED : PO_STATUS.WAITING_BILL;
  if (lines.every((i) => done(i.receivedQty, i.quantity))) return PO_STATUS.RECEIVED;
  if (lines.some((i) => (i.receivedQty || 0) > 0)) return PO_STATUS.PARTIAL_RECEIVED;
  return PO_STATUS.WAITING_RECEIPT;
};

/**
 * Status of a single work order (SPK) item based on its verified/received/pending quantities and latest BAPP.
 * @param {Object} item - order line `{ quantity, receivedQty, clearedQty, pendingQty, billOnly, schedule }`
 * @param {Object} order - `{ withReceipt }`
 * @param {string} [latestReceiptStatus] - current status of the most recently submitted BAPP containing the line
 * @returns {{ status: string, statusLabel: string }}
 */
const spkItemStatusOf = (item, order, latestReceiptStatus) => {
  let status;
  if (done(item.clearedQty, item.quantity)) {
    status = SPK_ITEM_STATUS.BILLED;
  } else if (order.withReceipt === false || isBillOnly(item)) {
    status = SPK_ITEM_STATUS.WAITING_BILL;
  } else if (round(item.receivedQty || 0, 4) > round(item.clearedQty || 0, 4)) {
    status = SPK_ITEM_STATUS.UNBILLED;
  } else if ((item.pendingQty || 0) > 0 || latestReceiptStatus === GR_STATUS.PENDING_APPROVAL) {
    status = SPK_ITEM_STATUS.PENDING_APPROVAL;
  } else if (latestReceiptStatus === GR_STATUS.REJECTED) {
    status = SPK_ITEM_STATUS.BAPP_REJECTED;
  } else {
    status = SPK_ITEM_STATUS.WAITING_BAPP;
  }
  return { status, statusLabel: SPK_ITEM_STATUS_LABEL[status] };
};

module.exports = { deriveOrderStatus, initialOrderStatus, receivableLines, isBillOnly, spkItemStatusOf };
