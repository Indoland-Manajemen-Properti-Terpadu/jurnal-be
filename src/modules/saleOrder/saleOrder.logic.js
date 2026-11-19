const { ORDER_STATUS, ORDER_ACTION } = require('./saleOrder.constant');

const OPEN_STATUSES = [ORDER_STATUS.DRAFT, ORDER_STATUS.WAITING_CONFIRMATION, ORDER_STATUS.CONFIRMED];

const ALLOWED_FROM = {
  [ORDER_ACTION.UPDATE]: OPEN_STATUSES,
  [ORDER_ACTION.SEND]: [ORDER_STATUS.DRAFT],
  [ORDER_ACTION.CONFIRM]: [ORDER_STATUS.WAITING_CONFIRMATION],
  [ORDER_ACTION.CANCEL]: [ORDER_STATUS.WAITING_CONFIRMATION, ORDER_STATUS.CONFIRMED],
  [ORDER_ACTION.DELETE]: [ORDER_STATUS.DRAFT],
  [ORDER_ACTION.INVOICE]: [ORDER_STATUS.CONFIRMED],
  [ORDER_ACTION.RESEND]: [ORDER_STATUS.WAITING_CONFIRMATION, ORDER_STATUS.CONFIRMED, ORDER_STATUS.COMPLETED],
};

/**
 * @param {{status: string}} order
 * @param {string} action - one of `ORDER_ACTION`
 * @throws {Error} with `code` `INVALID_STATUS`
 */
const assertTransition = (order, action) => {
  if (!ALLOWED_FROM[action].includes(order.status)) {
    throw Object.assign(new Error(`Pesanan berstatus ${order.status} dan tidak bisa diproses`), {
      code: 'INVALID_STATUS',
    });
  }
};

/**
 * Status users see. An order has no computed state (unlike a quote that expires), so it is the stored status; it is
 * still sent as `displayStatus` so every sale document reads its status from the same field.
 * @param {{status: string}} order
 * @returns {string}
 */
const getDisplayStatus = (order) => order.status;

/** Mongo filter of a list tab. @param {'running'|'finished'|'cancelled'} tab */
const tabFilter = (tab) => {
  switch (tab) {
    case 'running':
      return { status: { $in: OPEN_STATUSES } };
    case 'finished':
      return { status: ORDER_STATUS.COMPLETED };
    case 'cancelled':
      return { status: ORDER_STATUS.CANCELLED };
    default:
      throw new Error(`Tab tidak dikenal: ${tab}`);
  }
};

/**
 * KPI of the order list. Amounts are summed from raw totals (rounding is the caller's job); `counts` is the size
 * of each list tab (same split as `tabFilter`).
 * @param {Array<{status: string, total: number}>} rows
 */
const summarize = (rows) => {
  const awaiting = { amount: 0, count: 0 };
  const ready = { amount: 0, count: 0 };
  const invoiced = { amount: 0, count: 0 };
  const counts = { running: 0, finished: 0, cancelled: 0 };
  const add = (bucket, row) => {
    // eslint-disable-next-line no-param-reassign
    bucket.amount += row.total;
    // eslint-disable-next-line no-param-reassign
    bucket.count += 1;
  };
  rows.forEach((row) => {
    if (row.status === ORDER_STATUS.WAITING_CONFIRMATION) add(awaiting, row);
    if (row.status === ORDER_STATUS.CONFIRMED) add(ready, row);
    if (row.status === ORDER_STATUS.COMPLETED) add(invoiced, row);
    if (OPEN_STATUSES.includes(row.status)) counts.running += 1;
    else if (row.status === ORDER_STATUS.COMPLETED) counts.finished += 1;
    else if (row.status === ORDER_STATUS.CANCELLED) counts.cancelled += 1;
  });
  return { awaiting, ready, invoiced, counts };
};

module.exports = { assertTransition, tabFilter, summarize, getDisplayStatus };
