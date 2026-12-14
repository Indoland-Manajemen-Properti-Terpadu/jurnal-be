const moment = require('moment-timezone');
const { attachRefs } = require('../sale/saleDocument.refs');
const { QUOTE_STATUS, QUOTE_ACTION, NON_CUSTOMER_CONTACT_TYPES } = require('./saleQuote.constant');
const { computeSaleTotals } = require('../sale/sale.calc');

const APP_TIMEZONE = 'Asia/Jakarta';

const startOfJakartaDay = (date) => moment.tz(date, APP_TIMEZONE).startOf('day').toDate();

/** A SENT quote is valid through the whole Jakarta day of `validUntil`. */
const isExpired = (quote, now = new Date()) =>
  quote.status === QUOTE_STATUS.SENT && startOfJakartaDay(quote.validUntil) < startOfJakartaDay(now);

/**
 * Status shown to users. EXPIRED is a SENT quote past its validity; it is never stored.
 * @param {{status: string, validUntil: Date}} quote
 * @param {Date} [now]
 * @returns {'DRAFT'|'SENT'|'ACCEPTED'|'REJECTED'|'EXPIRED'|'VOID'}
 */
const getDisplayStatus = (quote, now = new Date()) => (isExpired(quote, now) ? 'EXPIRED' : quote.status);

const ALLOWED_FROM = {
  [QUOTE_ACTION.UPDATE]: [QUOTE_STATUS.DRAFT],
  [QUOTE_ACTION.SEND]: [QUOTE_STATUS.DRAFT],
  [QUOTE_ACTION.ACCEPT]: [QUOTE_STATUS.SENT],
  [QUOTE_ACTION.REJECT]: [QUOTE_STATUS.SENT],
  [QUOTE_ACTION.VOID]: [QUOTE_STATUS.DRAFT, QUOTE_STATUS.SENT, QUOTE_STATUS.ACCEPTED],
  // back to a draft to be changed and sent again, also after it expired
  [QUOTE_ACTION.REVISE]: [QUOTE_STATUS.SENT],
  [QUOTE_ACTION.DELETE]: [QUOTE_STATUS.DRAFT],
  // the email goes out again; an expired SENT quote is refused below (its PDF would show a validity date that passed)
  [QUOTE_ACTION.RESEND]: [QUOTE_STATUS.SENT, QUOTE_STATUS.ACCEPTED],
};

/**
 * @param {{status: string, validUntil: Date}} quote
 * @param {string} action - one of `QUOTE_ACTION`
 * @param {Date} [now]
 * @throws {Error} with `code` `INVALID_STATUS`, or `EXPIRED` for accept/reject of an expired quote
 */
const assertTransition = (quote, action, now = new Date()) => {
  if (!ALLOWED_FROM[action].includes(quote.status)) {
    throw Object.assign(new Error(`Penawaran berstatus ${quote.status} dan tidak bisa diproses`), {
      code: 'INVALID_STATUS',
    });
  }
  if ([QUOTE_ACTION.ACCEPT, QUOTE_ACTION.REJECT, QUOTE_ACTION.RESEND].includes(action) && isExpired(quote, now)) {
    throw Object.assign(new Error('Penawaran sudah melewati tanggal berlaku'), { code: 'EXPIRED' });
  }
};

/**
 * Mongo filter of a list tab. Expiry is part of the filter because EXPIRED is not stored.
 * @param {'running'|'accepted'|'finished'} tab
 * @param {Date} [now]
 */
const tabFilter = (tab, now = new Date()) => {
  const today = startOfJakartaDay(now);
  switch (tab) {
    case 'running':
      return {
        $or: [{ status: QUOTE_STATUS.DRAFT }, { status: QUOTE_STATUS.SENT, validUntil: { $gte: today } }],
      };
    case 'accepted':
      return { status: QUOTE_STATUS.ACCEPTED };
    case 'finished':
      return {
        $or: [
          { status: { $in: [QUOTE_STATUS.REJECTED, QUOTE_STATUS.VOID] } },
          { status: QUOTE_STATUS.SENT, validUntil: { $lt: today } },
        ],
      };
    default:
      throw new Error(`Tab tidak dikenal: ${tab}`);
  }
};

/** Mongo filter of one display status (`getDisplayStatus` values), so SENT and EXPIRED split at the Jakarta midnight. */
const statusFilter = (status, now = new Date()) => {
  const today = startOfJakartaDay(now);
  if (status === QUOTE_STATUS.SENT) return { status, validUntil: { $gte: today } };
  if (status === 'EXPIRED') return { status: QUOTE_STATUS.SENT, validUntil: { $lt: today } };
  return { status };
};

/**
 * KPI of the quote list. Amounts are summed from raw totals (rounding is the caller's job).
 * `conversionRate` = accepted / (accepted + rejected + expired) as a fraction, null when nothing finished.
 * `counts` is the size of each list tab (same split as `tabFilter`).
 * @param {Array<{status: string, validUntil: Date, total: number}>} rows
 * @param {Date} [now]
 * @returns {{awaiting: {amount: number, count: number}, accepted: {amount: number, count: number},
 *   counts: {running: number, accepted: number, finished: number}, conversionRate: number|null}}
 */
const summarize = (rows, now = new Date()) => {
  const awaiting = { amount: 0, count: 0 };
  const accepted = { amount: 0, count: 0 };
  let finished = 0;
  const counts = { running: 0, accepted: 0, finished: 0 };
  rows.forEach((row) => {
    const status = getDisplayStatus(row, now);
    if (status === QUOTE_STATUS.DRAFT || status === QUOTE_STATUS.SENT) counts.running += 1;
    else if (status === QUOTE_STATUS.ACCEPTED) counts.accepted += 1;
    else counts.finished += 1;
    if (status === QUOTE_STATUS.SENT) {
      awaiting.amount += row.finalAmount ?? row.total;
      awaiting.count += 1;
    } else if (status === QUOTE_STATUS.ACCEPTED) {
      accepted.amount += row.finalAmount ?? row.total;
      accepted.count += 1;
      finished += 1;
    } else if (status === QUOTE_STATUS.REJECTED || status === 'EXPIRED') {
      finished += 1;
    }
  });
  return { awaiting, accepted, counts, conversionRate: finished ? accepted.count / finished : null };
};

/**
 * Price the lines of a quote with the same calculation as an invoice, so a quote and the invoice made from it agree.
 * @param {{items: Array<{quantity: number, unitPrice: number, taxRate?: number}>, isPriceIncludeTax?: boolean,
 *   discountType?: string|null, discountValue?: number}} data - `taxRate` as a fraction (0.11)
 * @param {number} precision
 * @returns {{items: Array, subtotal: number, discountAmount: number, taxAmount: number, total: number}}
 */
const priceQuote = (data, precision) => {
  const { items, subtotal, discountAmount, taxAmount, withholdingAmount, finalAmount, taxBreakdown, total } =
    computeSaleTotals({ ...data, precision });
  return {
    items: data.items.map((item, index) => ({
      ...item,
      ...(Array.isArray(item.taxes) && { taxes: item.taxes.map((tax) => tax.id) }),
      amount: items[index].amount,
      discountAmount: items[index].discountAmount,
      taxAmount: items[index].taxAmount,
      withholdingAmount: items[index].withholdingAmount,
      ...(items[index].taxBreakdown && { taxBreakdown: items[index].taxBreakdown }),
    })),
    subtotal,
    discountAmount,
    taxAmount,
    withholdingAmount,
    finalAmount,
    taxBreakdown,
    total,
  };
};

/** Customers are the contacts with at least one type other than Supplier or Karyawan (Pelanggan, Unit, Lainnya). */
const isCustomerContact = (contact) =>
  (contact.contactType || []).some((type) => !NON_CUSTOMER_CONTACT_TYPES.includes(type));

/**
 * Discount of an update: the body merged with the stored quote, then checked as a whole (Joi only sees the body, so
 * `{discountValue: 150}` or `{discountType: 'percentage'}` alone would slip through).
 * @throws {Error} with `code` `INVALID_DISCOUNT` for a percentage above 100
 */
const resolveDiscount = (data, stored) => {
  const discountType = data.discountType !== undefined ? data.discountType : stored.discountType;
  if (!discountType) return { discountType: null, discountValue: 0 };
  const discountValue = data.discountValue ?? stored.discountValue ?? 0;
  if (discountType === 'percentage' && discountValue > 100) {
    throw Object.assign(new Error('Diskon persen tidak boleh lebih dari 100'), { code: 'INVALID_DISCOUNT' });
  }
  return { discountType, discountValue };
};

/**
 * `$set` of a draft update. A field the body does not send is left alone: only an explicit empty `paymentTerm`
 * clears it.
 */
const buildUpdateSet = (rest, priced, userId) => {
  const set = { ...rest, ...priced, updatedBy: userId };
  if (rest.paymentTerm !== undefined) set.paymentTerm = rest.paymentTerm || null;
  return set;
};

/**
 * Today in Jakarta as a date-only value: midnight UTC of the Jakarta calendar day. The forms send dates as
 * `YYYY-MM-DD`, which is stored as midnight UTC, so a document the API dates itself must use the same convention
 * (a Jakarta-midnight timestamp would load in the edit form one day early).
 */
const jakartaToday = (now = new Date()) => new Date(`${moment.tz(now, APP_TIMEZONE).format('YYYY-MM-DD')}T00:00:00.000Z`);

/** `date` (a date-only value) plus `days` calendar days. */
const addDays = (date, days) => new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

/** Replace the bare order id of each quote with `{ id, transactionNumber }` (see `attachRefs`). */
const attachOrders = (quotes, orders) => attachRefs(quotes, 'order', orders);

module.exports = {
  attachOrders,
  jakartaToday,
  addDays,
  startOfJakartaDay,
  resolveDiscount,
  buildUpdateSet,
  getDisplayStatus,
  assertTransition,
  tabFilter,
  statusFilter,
  summarize,
  priceQuote,
  isCustomerContact,
};
