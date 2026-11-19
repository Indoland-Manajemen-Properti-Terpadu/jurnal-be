const { round } = require('../../utils/math');
const { SALE_STATUS } = require('../sale/sale.constant');
const { RETURN_STATUS } = require('./saleReturn.constant');
const { getItemPriority } = require('../salePayment/salePayment.overpayment');

/** Pure rules for using the credit of a posted return on another invoice of the customer (no mongoose). */

const fail = (code, message) => Object.assign(new Error(message), { code });

const PAYABLE = [SALE_STATUS.SENT, SALE_STATUS.PARTIAL_PAID, SALE_STATUS.OVERDUE];
const sameId = (a, b) => String((a && a._id) || a) === String((b && b._id) || b);

/**
 * @throws {Error} with `code`: `INVALID_STATUS`, `AMOUNT_INVALID`, `CREDIT_EXCEEDED`, `WRONG_CUSTOMER`,
 *   `SALE_NOT_PAYABLE` or `INVOICE_EXCEEDED`
 */
const assertCanApply = (ret, sale, amount) => {
  if (ret.status !== RETURN_STATUS.POSTED)
    throw fail('INVALID_STATUS', `Retur berstatus ${ret.status} dan tidak punya kredit`);
  if (!(amount > 0)) throw fail('AMOUNT_INVALID', 'Jumlah kredit harus lebih dari 0');
  if (amount > ret.creditRemaining) {
    throw fail('CREDIT_EXCEEDED', `Jumlah melebihi sisa kredit retur (sisa ${ret.creditRemaining})`);
  }
  if (!sameId(ret.customer, sale.customer)) throw fail('WRONG_CUSTOMER', 'Faktur bukan milik pelanggan retur ini');
  if (!PAYABLE.includes(sale.status)) {
    throw fail('SALE_NOT_PAYABLE', 'Kredit hanya bisa dipakai pada faktur yang sudah terbit dan belum lunas');
  }
  if (amount > sale.remainingAmount) {
    throw fail('INVOICE_EXCEEDED', `Jumlah melebihi sisa tagihan faktur (sisa ${sale.remainingAmount})`);
  }
};

/**
 * How the credit lands on the invoice lines, the way a cash payment is placed: by payment priority, then in order,
 * each line up to what it still owes. What no line can take (invoice-level adjustments) goes on the first line. The
 * late fee is not covered by credit.
 * @returns {Array<{saleItem, amount: number}>}
 */
const allocateCreditToItems = (items, amount, precision = 2) => {
  let left = round(amount, precision);
  const lines = [];
  const ordered = items
    .map((item, index) => ({ item, index, priority: getItemPriority(item) }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map((row) => row.item);
  ordered.forEach((item) => {
    const unpaid = Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0));
    const put = Math.min(unpaid, left);
    if (put > 0) {
      lines.push({ saleItem: item._id, amount: round(put, precision) });
      left = round(left - put, precision);
    }
  });
  if (left > 0 && items.length > 0) lines.push({ saleItem: items[0]._id, amount: left });
  return lines;
};

/**
 * The invoice after credit is applied or undone: credit counts as paid, so the payment code that works out
 * `finalAmount - paidAmount` stays right. `creditAppliedAmount` keeps it apart from cash received.
 * @param {{finalAmount: number, paidAmount?: number, creditAppliedAmount?: number, dueDate?: Date}} sale
 * @param {'apply'|'undo'} direction
 * @param {{precision?: number, now?: Date}} [options]
 */
const invoiceAfterCredit = (sale, amount, direction, { precision = 2, now = new Date() } = {}) => {
  const sign = direction === 'apply' ? 1 : -1;
  const paidAmount = Math.max(0, round((sale.paidAmount || 0) + sign * amount, precision));
  const creditAppliedAmount = Math.max(0, round((sale.creditAppliedAmount || 0) + sign * amount, precision));
  const remainingAmount = Math.max(0, round(sale.finalAmount - paidAmount, precision));
  let status;
  if (remainingAmount <= 0) status = SALE_STATUS.PAID;
  else if (paidAmount > 0) status = SALE_STATUS.PARTIAL_PAID;
  else status = sale.dueDate && new Date(sale.dueDate) < now ? SALE_STATUS.OVERDUE : SALE_STATUS.SENT;
  return { paidAmount, remainingAmount, creditAppliedAmount, status };
};

/**
 * Split an amount over receivable accounts by weight (the weight of a line is its final amount). Lines of one account
 * are one part; the last part takes the rounding rest so the parts add up to the total. With no weight at all the
 * first account takes everything.
 * @param {Array<{account, weight: number}>} lines
 * @returns {Array<{account, amount: number}>}
 */
const splitCreditByAccount = (lines, total, precision = 2) => {
  const byAccount = new Map();
  const accounts = new Map();
  lines.forEach((l) => {
    const key = String(l.account);
    accounts.set(key, l.account);
    byAccount.set(key, (byAccount.get(key) || 0) + (l.weight || 0));
  });
  // an account with no weight (a line worth nothing) takes no part
  const keys = [...byAccount.keys()].filter((key) => byAccount.get(key) > 0);
  if (keys.length === 0) return [{ account: lines[0].account, amount: round(total, precision) }];
  const weightSum = keys.reduce((t, key) => t + byAccount.get(key), 0);
  let left = round(total, precision);
  return keys.map((key, i) => {
    const amount = i === keys.length - 1 ? left : round((total * byAccount.get(key)) / weightSum, precision);
    left = round(left - amount, precision);
    return { account: accounts.get(key), amount };
  });
};

/**
 * What the credit applied to an invoice credits, per receivable account: the account of the line each part of the
 * credit was placed on (see `allocateCreditToItems`), else the default mapping.
 * @returns {Array<{account, amount: number}>}
 */
const receivableCredits = (items, allocation, defaultAccount, precision = 2) => {
  const byAccount = new Map();
  allocation.forEach((line) => {
    const item = items.find((i) => String(i._id) === String(line.saleItem));
    const account =
      (item &&
        (item.accountReceivable && item.accountReceivable._id ? item.accountReceivable._id : item.accountReceivable)) ||
      defaultAccount;
    byAccount.set(account, round((byAccount.get(account) || 0) + line.amount, precision));
  });
  return [...byAccount.entries()].map(([account, amount]) => ({ account, amount }));
};

module.exports = { assertCanApply, allocateCreditToItems, invoiceAfterCredit, splitCreditByAccount, receivableCredits };
