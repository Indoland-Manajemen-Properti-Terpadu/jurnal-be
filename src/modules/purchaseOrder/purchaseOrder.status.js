/**
 * Pure status of a sent purchase order (no mongoose, unit tested), from its lines:
 *   - an order with receipts (`withReceipt`) is SENT until something is received, PARTIAL_RECEIVED until every
 *     receivable line is received, then RECEIVED;
 *   - an order without receipts stays SENT until it is billed;
 *   - either is fully billed and settled: COMPLETED, or MAINTENANCE while its retention is not released and paid.
 * Bill-only lines (the down payment line, shipping) are never received, only billed. DRAFT, CLOSED and VOID are kept.
 */
const { PO_STATUS } = require('./purchaseOrder.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { round } = require('../../utils/math');

const done = (part, whole) => round(part || 0, 4) >= round(whole || 0, 4);

/** Whether a line is billed without a receipt: the down payment line and extra costs such as shipping. */
const isBillOnly = (item) => !!item.billOnly || !!(item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE);

/** Lines of the order that are received with a FPB/BAPP. */
const receivableLines = (order) => (order.items || []).filter((i) => !isBillOnly(i));

/**
 * @param {Object} order - `{ status, withReceipt, items: [{ quantity, receivedQty, billedQty, schedule }] }`
 * @param {Object} [context]
 * @param {boolean} [context.billsSettled] - every bill of the order is paid (or credited) in full
 * @param {boolean} [context.retentionOpen] - retention is still held, or its release is not paid yet
 * @returns {string} PO_STATUS
 */
const deriveOrderStatus = (order, { billsSettled = false, retentionOpen = false } = {}) => {
  if ([PO_STATUS.DRAFT, PO_STATUS.CLOSED, PO_STATUS.VOID].includes(order.status)) return order.status;
  const items = order.items || [];
  const allBilled = items.length > 0 && items.every((i) => done(i.billedQty, i.quantity));
  if (allBilled && billsSettled) return retentionOpen ? PO_STATUS.MAINTENANCE : PO_STATUS.COMPLETED;
  if (order.withReceipt === false) return PO_STATUS.SENT;

  const lines = receivableLines(order);
  if (lines.length === 0) return PO_STATUS.SENT;
  if (lines.every((i) => done(i.receivedQty, i.quantity))) return PO_STATUS.RECEIVED;
  if (lines.some((i) => (i.receivedQty || 0) > 0)) return PO_STATUS.PARTIAL_RECEIVED;
  return PO_STATUS.SENT;
};

module.exports = { deriveOrderStatus, receivableLines, isBillOnly };
