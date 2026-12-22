const { ORDER_STATUS, ORDER_ACTION } = require('./saleOrder.constant');
const { roundMoney } = require('../../utils/money');

const OPEN_STATUSES = [ORDER_STATUS.DRAFT, ORDER_STATUS.WAITING_CONFIRMATION, ORDER_STATUS.CONFIRMED];
// still has quantity to invoice: the order is picked from the invoice form while it is in one of these
const INVOICEABLE_STATUSES = [ORDER_STATUS.CONFIRMED, ORDER_STATUS.PARTIALLY_INVOICED];
// not finished, not cancelled: the "Berjalan" tab
const RUNNING_STATUSES = [...OPEN_STATUSES, ORDER_STATUS.PARTIALLY_INVOICED];

const ALLOWED_FROM = {
  [ORDER_ACTION.UPDATE]: OPEN_STATUSES,
  [ORDER_ACTION.SEND]: [ORDER_STATUS.DRAFT],
  [ORDER_ACTION.CONFIRM]: [ORDER_STATUS.WAITING_CONFIRMATION],
  [ORDER_ACTION.CANCEL]: [ORDER_STATUS.WAITING_CONFIRMATION, ORDER_STATUS.CONFIRMED],
  [ORDER_ACTION.DELETE]: [ORDER_STATUS.DRAFT],
  [ORDER_ACTION.INVOICE]: INVOICEABLE_STATUSES,
  [ORDER_ACTION.RESEND]: [
    ORDER_STATUS.WAITING_CONFIRMATION,
    ORDER_STATUS.CONFIRMED,
    ORDER_STATUS.PARTIALLY_INVOICED,
    ORDER_STATUS.COMPLETED,
  ],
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
      return { status: { $in: RUNNING_STATUSES } };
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
  const partial = { amount: 0, count: 0 };
  const invoiced = { amount: 0, count: 0 };
  const counts = { running: 0, finished: 0, cancelled: 0 };
  const add = (bucket, row) => {
    // eslint-disable-next-line no-param-reassign
    bucket.amount += row.finalAmount ?? row.total;
    // eslint-disable-next-line no-param-reassign
    bucket.count += 1;
  };
  rows.forEach((row) => {
    if (row.status === ORDER_STATUS.WAITING_CONFIRMATION) add(awaiting, row);
    if (row.status === ORDER_STATUS.CONFIRMED) add(ready, row);
    if (row.status === ORDER_STATUS.PARTIALLY_INVOICED) add(partial, row);
    if (row.status === ORDER_STATUS.COMPLETED) add(invoiced, row);
    if (RUNNING_STATUSES.includes(row.status)) counts.running += 1;
    else if (row.status === ORDER_STATUS.COMPLETED) counts.finished += 1;
    else if (row.status === ORDER_STATUS.CANCELLED) counts.cancelled += 1;
  });
  return { awaiting, ready, partial, invoiced, counts };
};

/** Same order-list KPIs from database-grouped totals, without loading every order into application memory. */
const summarizeGroups = (groups) => {
  const awaiting = { amount: 0, count: 0 };
  const ready = { amount: 0, count: 0 };
  const partial = { amount: 0, count: 0 };
  const invoiced = { amount: 0, count: 0 };
  const counts = { running: 0, finished: 0, cancelled: 0 };
  const add = (bucket, group) => {
    // eslint-disable-next-line no-param-reassign
    bucket.amount += Number(group.amount) || 0;
    // eslint-disable-next-line no-param-reassign
    bucket.count += Number(group.count) || 0;
  };
  groups.forEach((group) => {
    const status = group._id;
    if (status === ORDER_STATUS.WAITING_CONFIRMATION) add(awaiting, group);
    if (status === ORDER_STATUS.CONFIRMED) add(ready, group);
    if (status === ORDER_STATUS.PARTIALLY_INVOICED) add(partial, group);
    if (status === ORDER_STATUS.COMPLETED) add(invoiced, group);
    if (RUNNING_STATUSES.includes(status)) counts.running += Number(group.count) || 0;
    else if (status === ORDER_STATUS.COMPLETED) counts.finished += Number(group.count) || 0;
    else if (status === ORDER_STATUS.CANCELLED) counts.cancelled += Number(group.count) || 0;
  });
  return { awaiting, ready, partial, invoiced, counts };
};

const QTY_SCALE = 10000;
const roundQty = (value) => Math.round((Number(value) || 0) * QTY_SCALE) / QTY_SCALE;

/** What is left to invoice on an order line. */
const remainingQty = (item) => Math.max(0, roundQty(roundQty(item.quantity) - roundQty(item.invoicedQty)));

/** The order lines as the API returns them: with `invoicedQty` and `remainingQty`. @param {Array<Object>} items */
const withProgress = (items = []) =>
  items.map((item) => ({ ...item, invoicedQty: roundQty(item.invoicedQty), remainingQty: remainingQty(item) }));

/**
 * Status of a confirmed order from its invoiced quantities: nothing invoiced is CONFIRMED, something left is
 * PARTIALLY_INVOICED, nothing left is COMPLETED.
 * @param {Array<{quantity: number, invoicedQty?: number}>} items
 */
const statusFromProgress = (items) => {
  if (!items.some((item) => roundQty(item.invoicedQty) > 0)) return ORDER_STATUS.CONFIRMED;
  return items.every((item) => remainingQty(item) === 0) ? ORDER_STATUS.COMPLETED : ORDER_STATUS.PARTIALLY_INVOICED;
};

const planError = (code, message) => Object.assign(new Error(message), { code });

/**
 * The quantity an invoice takes from each order line. Invoice lines carry `saleOrderItem` (the order line they bill);
 * their quantities add up per order line and may not pass what is left. An invoice with no such line bills everything
 * that is left (how an invoice from an order worked before parts existed).
 * @param {Array<{id?: *, _id?: *, description?: string, quantity: number, invoicedQty?: number}>} orderItems
 * @param {Array<{saleOrderItem?: *, quantity: number}>} lines - invoice lines
 * @returns {Array<{item: string, quantity: number}>}
 * @throws {Error} code `UNKNOWN_ITEM`, `OVER_REMAINING` or `NOTHING_LEFT`
 */
const planInvoice = (orderItems, lines = []) => {
  const idOf = (item) => String(item.id || item._id);
  const linked = lines.filter((line) => line.saleOrderItem);
  if (linked.length === 0) {
    const all = orderItems
      .filter((item) => remainingQty(item) > 0)
      .map((item) => ({ item: idOf(item), quantity: remainingQty(item) }));
    if (all.length === 0) throw planError('NOTHING_LEFT', 'Pesanan ini sudah difakturkan seluruhnya');
    return all;
  }
  const wanted = new Map();
  linked.forEach((line) => {
    const key = String(line.saleOrderItem);
    wanted.set(key, roundQty((wanted.get(key) || 0) + Number(line.quantity)));
  });
  const byId = new Map(orderItems.map((item) => [idOf(item), item]));
  return [...wanted].map(([key, quantity]) => {
    const item = byId.get(key);
    if (!item) throw planError('UNKNOWN_ITEM', 'Ada item faktur yang tidak berasal dari pesanan ini');
    if (quantity > remainingQty(item)) {
      const name = item.description || (item.product && item.product.name) || 'item';
      throw planError(
        'OVER_REMAINING',
        `Qty ${name} melebihi sisa pesanan (sisa ${remainingQty(item)}, diminta ${quantity})`
      );
    }
    return { item: key, quantity };
  });
};

/**
 * The invoices of a presented order with what each bills, and how much of the order value is invoiced and left. An
 * invoice bills `finalAmount + returnedAmount` (a return lowers `finalAmount` but the order was still billed that much).
 * Amounts are summed raw and rounded once. An invoice that cannot be found keeps its id with no amount.
 * @param {{total: number, precision?: number, invoices?: Array<{sale: *, items: Array}>}} order
 * @param {Array<{_id: *, transactionNumber: string, transactionDate: Date, status: string, finalAmount: number, returnedAmount?: number}>} saleRows
 * @returns {{invoices: Array<Object>, invoicedAmount: number, remainingAmount: number}}
 */
const buildInvoiceList = (order, saleRows) => {
  const byId = new Map(saleRows.map((row) => [String(row._id), row]));
  let invoiced = 0;
  const invoices = (order.invoices || []).map((entry) => {
    const row = byId.get(String(entry.sale));
    const amount = row ? (row.finalAmount || 0) + (row.returnedAmount || 0) : null;
    if (amount !== null) invoiced += amount;
    return {
      sale: { id: String(entry.sale), transactionNumber: row ? row.transactionNumber : null },
      transactionDate: row ? row.transactionDate : null,
      status: row ? row.status : null,
      amount: amount === null ? null : roundMoney(amount, order.precision),
      items: entry.items,
    };
  });
  return {
    invoices,
    invoicedAmount: roundMoney(invoiced, order.precision),
    remainingAmount: roundMoney(Math.max(0, (order.finalAmount ?? order.total ?? 0) - invoiced), order.precision),
  };
};

module.exports = {
  buildInvoiceList,
  INVOICEABLE_STATUSES,
  assertTransition,
  tabFilter,
  summarize,
  summarizeGroups,
  getDisplayStatus,
  roundQty,
  remainingQty,
  withProgress,
  statusFromProgress,
  planInvoice,
};
