const { round } = require('../../utils/math');
const { SALE_STATUS } = require('../sale/sale.constant');
const { proportionalAmount } = require('../purchase/purchase.calc');
const { jakartaMonthRange } = require('../salePayment/salePayment.summary');
const { RETURN_STATUS, RETURN_ACTION, SETTLEMENT } = require('./saleReturn.constant');

/** Pure rules of a sale return (no mongoose, so they can be unit tested). */

const fail = (code, message) => Object.assign(new Error(message), { code });

/**
 * Amounts of a return against an invoice. A line is returned by quantity: the part of each invoice line amount that
 * belongs to the returned quantity, worked out on the running total of what was returned (so returns in parts add up
 * to the invoice line exactly, also with rounding).
 *
 * `finalAmount` is the receivable the return reverses: amount - discount + tax - withholding.
 * @param {{items: Array<{_id, quantity: number, amount?: number, discountAmount?: number, taxAmount?: number,
 *   withholdingAmount?: number, returnedQty?: number}>}} sale
 * @param {Array<{saleItem, quantity: number}>} lines
 * @param {number} [precision=2]
 * @returns {{items: Array, amount: number, discountAmount: number, net: number, taxAmount: number,
 *   withholdingAmount: number, finalAmount: number}}
 * @throws {Error} with `code` `UNKNOWN_ITEM`, `DUPLICATE_ITEM` or `OVER_RETURN`
 */
const calculateReturn = (sale, lines, precision = 2) => {
  const seen = new Set();

  const items = lines.map((line) => {
    const saleItem = sale.items.find((i) => String(i._id) === String(line.saleItem));
    if (!saleItem) throw fail('UNKNOWN_ITEM', 'Baris tidak ada di faktur');
    if (seen.has(String(saleItem._id))) throw fail('DUPLICATE_ITEM', 'Baris faktur tidak boleh dobel');
    seen.add(String(saleItem._id));

    const before = saleItem.returnedQty || 0;
    const after = round(before + line.quantity, 4);
    if (after > round(saleItem.quantity, 4)) {
      throw fail('OVER_RETURN', `Jumlah retur melebihi jumlah di faktur (sisa ${round(saleItem.quantity - before, 4)})`);
    }
    // the part of the line that this return adds to what was returned before
    const part = (value) =>
      round(
        proportionalAmount(value || 0, saleItem.quantity, after, precision) -
          proportionalAmount(value || 0, saleItem.quantity, before, precision),
        precision
      );
    return {
      saleItem: saleItem._id,
      quantity: line.quantity,
      amount: part(saleItem.amount),
      discountAmount: part(saleItem.discountAmount),
      taxAmount: part(saleItem.taxAmount),
      withholdingAmount: part(saleItem.withholdingAmount),
      taxBreakdown: (saleItem.taxBreakdown || []).map((detail) => ({
        tax: detail.tax,
        name: detail.name,
        rate: detail.rate,
        effect: detail.effect,
        amount: part(detail.amount),
      })),
    };
  });

  const sum = (field) =>
    round(
      items.reduce((total, item) => total + item[field], 0),
      precision
    );
  const amount = sum('amount');
  const discountAmount = sum('discountAmount');
  const taxAmount = sum('taxAmount');
  const withholdingAmount = sum('withholdingAmount');
  const taxBreakdown = items
    .flatMap((item) => item.taxBreakdown)
    .reduce((rows, detail) => {
      const existing = rows.find((row) => String(row.tax) === String(detail.tax));
      if (existing) existing.amount = round(existing.amount + detail.amount, precision);
      else rows.push({ ...detail });
      return rows;
    }, []);
  const net = round(amount - discountAmount, precision);

  return {
    items,
    amount,
    discountAmount,
    net,
    taxAmount,
    withholdingAmount,
    taxBreakdown,
    finalAmount: round(net + taxAmount - withholdingAmount, precision),
  };
};

/**
 * How much of a return takes off the invoice and how much becomes credit with the customer.
 * REDUCE_INVOICE: up to what the invoice still owes, the rest is credit; CUSTOMER_CREDIT: all of it is credit.
 * @param {{finalAmount: number, remaining: number, settlement: string}} params
 * @param {number} [precision=2]
 * @returns {{applied: number, credit: number}}
 */
const canUseCustomerCredit = (sale) => (sale.paidAmount || 0) > 0;

const splitSettlement = ({ finalAmount, remaining, settlement }, precision = 2) => {
  const applied =
    settlement === SETTLEMENT.REDUCE_INVOICE ? round(Math.min(finalAmount, Math.max(remaining, 0)), precision) : 0;
  return { applied, credit: round(finalAmount - applied, precision) };
};

/**
 * Status users see: Draf, Terbit (posted, credit still unused), Selesai (posted, nothing left to use) or Dibatalkan.
 * @returns {'DRAFT'|'ISSUED'|'COMPLETED'|'VOID'}
 */
const getDisplayStatus = (ret) => {
  if (ret.status === RETURN_STATUS.VOID) return 'VOID';
  if (ret.status === RETURN_STATUS.DRAFT) return 'DRAFT';
  if (ret.status === RETURN_STATUS.PENDING_APPROVAL) return 'PENDING_APPROVAL';
  if (ret.status === RETURN_STATUS.REJECTED) return 'REJECTED';
  return ret.creditRemaining > 0 || ret.refundHeld > 0 ? 'ISSUED' : 'COMPLETED';
};

const ALLOWED_FROM = {
  [RETURN_ACTION.UPDATE]: [RETURN_STATUS.DRAFT, RETURN_STATUS.REJECTED],
  [RETURN_ACTION.POST]: [RETURN_STATUS.PENDING_APPROVAL],
  [RETURN_ACTION.VOID]: [RETURN_STATUS.POSTED],
  [RETURN_ACTION.DELETE]: [RETURN_STATUS.DRAFT, RETURN_STATUS.REJECTED],
  [RETURN_ACTION.REFUND]: [RETURN_STATUS.POSTED],
  [RETURN_ACTION.UNREFUND]: [RETURN_STATUS.POSTED],
};

/**
 * @throws {Error} with `code` `INVALID_STATUS`, `CREDIT_USED` (credit already paid back, so no void), `NO_CREDIT` or
 * `NOT_REFUNDED`
 */
const assertTransition = (ret, action) => {
  if (!ALLOWED_FROM[action].includes(ret.status)) {
    throw fail('INVALID_STATUS', `Retur berstatus ${ret.status} dan tidak bisa diproses`);
  }
  if (action === RETURN_ACTION.VOID && ret.status === RETURN_STATUS.POSTED && (ret.creditUsed > 0 || ret.refundHeld > 0)) {
    throw fail(
      'CREDIT_USED',
      'Kredit retur sudah dipakai atau dikembalikan. Batalkan pemakaian kredit atau pengembalian dananya terlebih dahulu'
    );
  }
  if (action === RETURN_ACTION.REFUND && !(ret.creditRemaining > 0)) {
    throw fail('NO_CREDIT', 'Retur ini tidak punya sisa kredit untuk dikembalikan');
  }
  if (action === RETURN_ACTION.UNREFUND && !ret.refundJournal) {
    throw fail('NOT_REFUNDED', 'Retur ini belum pernah dikembalikan dananya');
  }
};

/** Mongo filter of a list tab. @param {'draft'|'issued'|'completed'|'cancelled'} tab */
const tabFilter = (tab) => {
  switch (tab) {
    case 'draft':
      return { status: RETURN_STATUS.DRAFT };
    case 'pending':
      return { status: RETURN_STATUS.PENDING_APPROVAL };
    case 'rejected':
      return { status: RETURN_STATUS.REJECTED };
    case 'issued':
      return { status: RETURN_STATUS.POSTED, $or: [{ creditRemaining: { $gt: 0 } }, { refundHeld: { $gt: 0 } }] };
    case 'completed':
      return { status: RETURN_STATUS.POSTED, creditRemaining: { $not: { $gt: 0 } }, refundHeld: { $not: { $gt: 0 } } };
    case 'cancelled':
      return { status: RETURN_STATUS.VOID };
    default:
      throw new Error(`Tab tidak dikenal: ${tab}`);
  }
};

/**
 * Figures of the list: posted this Jakarta month, credit with customers that is still unused, drafts waiting to be
 * posted, and the size of each tab. Amounts are raw sums (the caller rounds).
 * @param {Array<{status: string, finalAmount: number, creditRemaining?: number, transactionDate: Date}>} rows
 * @param {Date} [now]
 */
const summarize = (rows, now = new Date(), selectedRange = false) => {
  const { start, end } = jakartaMonthRange(now);
  const thisMonth = { amount: 0, count: 0 };
  const credit = { amount: 0, count: 0 };
  const waiting = { amount: 0, count: 0 };
  const counts = { draft: 0, pending: 0, rejected: 0, issued: 0, completed: 0, cancelled: 0 };
  rows.forEach((row) => {
    const status = getDisplayStatus(row);
    if (status === 'DRAFT') {
      counts.draft += 1;
    } else if (status === 'PENDING_APPROVAL') {
      counts.pending += 1;
      waiting.amount += row.finalAmount;
      waiting.count += 1;
    } else if (status === 'REJECTED') {
      counts.rejected += 1;
    } else if (status === 'VOID') {
      counts.cancelled += 1;
    } else {
      if (status === 'ISSUED') {
        counts.issued += 1;
        credit.amount += row.creditRemaining;
        credit.count += 1;
      } else {
        counts.completed += 1;
      }
      if (selectedRange || (row.transactionDate >= start && row.transactionDate <= end)) {
        thisMonth.amount += row.finalAmount;
        thisMonth.count += 1;
      }
    }
  });
  return { thisMonth, credit, waiting, counts };
};

/**
 * The invoice after a return is posted or voided. What a return takes off the invoice lowers `finalAmount` (the same
 * way a decrease adjustment does, so the payment code that works out `finalAmount - paidAmount` stays right); the
 * remaining amount and the status follow.
 * @param {{finalAmount: number, paidAmount?: number, returnedAmount?: number}} sale
 * @param {number} applied - what the return took off the invoice
 * @param {'post'|'void'} direction
 * @param {number} [precision=2]
 * @returns {{finalAmount: number, remainingAmount: number, returnedAmount: number, status: string}}
 */
const invoiceAfterReturn = (sale, applied, direction, precision = 2) => {
  const sign = direction === 'post' ? -1 : 1;
  const finalAmount = round(sale.finalAmount + sign * applied, precision);
  const returnedAmount = Math.max(0, round((sale.returnedAmount || 0) - sign * applied, precision));
  const paid = sale.paidAmount || 0;
  const remainingAmount = Math.max(0, round(finalAmount - paid, precision));
  let status;
  if (remainingAmount <= 0) status = SALE_STATUS.PAID;
  else if (paid > 0) status = SALE_STATUS.PARTIAL_PAID;
  else status = SALE_STATUS.SENT;
  return { finalAmount, remainingAmount, returnedAmount, status };
};

/**
 * Ids of the returned lines whose invoice line made no journal (the invoice was issued without the accounts). A
 * return reverses the invoice journal, so it has nothing to reverse for them.
 * @param {{items: Array<{_id, journalTransaction?}>}} sale
 * @param {Array<{saleItem}>} lines
 */
const linesWithoutJournal = (sale, lines) =>
  lines
    .map((line) => sale.items.find((item) => String(item._id) === String(line.saleItem)))
    // a line worth nothing makes no invoice journal, so it has none to reverse
    .filter((item) => item && !item.journalTransaction && (item.amount || 0) + (item.taxAmount || 0) > 0)
    .map((item) => item._id);

/** Why an invoice that a return was posted against cannot have its lines or amounts changed. */
const RETURN_BLOCKED_MESSAGE =
  'Faktur ini punya retur yang sudah terbit, jadi baris, diskon, PPh, dan harganya tidak bisa diubah. Batalkan returnya terlebih dahulu.';

/**
 * Whether a posted return has cut this invoice. A return changes `finalAmount` (and the returned quantity of its lines)
 * and has its own journal, so anything that works the invoice out again from its lines would undo it.
 * `returnedQty` also covers a credit-only return, which cuts no amount.
 */
const hasPostedReturn = (sale) =>
  (sale.returnedAmount || 0) > 0 || (sale.items || []).some((item) => (item.returnedQty || 0) > 0);

const AMOUNT_FIELDS = [
  'items',
  'discountType',
  'discountValue',
  'withholdingType',
  'withholdingValue',
  'withholdingAccount',
  'isPriceIncludeTax',
];

/** Whether an update of an invoice changes what it is worth (its lines, discount, withholding or tax mode). */
const changesAmounts = (updateData) => AMOUNT_FIELDS.some((field) => updateData[field] !== undefined);

/**
 * What a return can take off an invoice: the remaining amount without the late fee that is still unpaid (the fee has
 * its own receivable account and is not part of the returned lines).
 */
const remainingWithoutLateFee = (sale, precision = 2) =>
  Math.max(
    0,
    round(sale.remainingAmount - Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0)), precision)
  );

module.exports = {
  canUseCustomerCredit,
  linesWithoutJournal,
  RETURN_BLOCKED_MESSAGE,
  hasPostedReturn,
  changesAmounts,
  remainingWithoutLateFee,
  calculateReturn,
  splitSettlement,
  getDisplayStatus,
  assertTransition,
  tabFilter,
  summarize,
  invoiceAfterReturn,
};
