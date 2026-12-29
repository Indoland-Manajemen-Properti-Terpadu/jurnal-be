/**
 * Pure helpers for the "Sumber" (source) of a journal. No mongoose, so they can be unit tested.
 * `sourceType` is written by the module that posts the journal automatically; null/empty = manual journal.
 */

/** `sourceType` of auto journals created by modules that did not have their own constant yet. */
const JOURNAL_SOURCE = {
  SALE: 'SALE',
  SALE_PAYMENT: 'SALE_PAYMENT',
  SALE_ADJUSTMENT: 'SALE_ADJUSTMENT',
  SALE_RETURN: 'SALE_RETURN',
  BANK_RECONCILIATION: 'BANK_RECONCILIATION',
  OPENING_BALANCE: 'OPENING_BALANCE',
  PERIOD_CLOSING: 'PERIOD_CLOSING',
};

const MODULE_LABEL = {
  PETTY_CASH: 'Kas Kecil',
  STOCK: 'Gudang',
  PURCHASE: 'Pembelian',
  ASSET: 'Aset',
  SALE: 'Penjualan',
  SALE_PAYMENT: 'Pembayaran Penjualan',
  SALE_ADJUSTMENT: 'Penjualan',
  SALE_RETURN: 'Retur Penjualan',
  BANK_RECONCILIATION: 'Rekonsiliasi Bank',
  STOCK_OPNAME: 'Gudang',
  STOCK_OPENING: 'Stok awal',
  EXPENSE_PAYMENT: 'Pembayaran Biaya',
  EXPENSE: 'Biaya',
  OPENING_BALANCE: 'Saldo Awal',
  PERIOD_CLOSING: 'Tutup Periode',
};

// longest key first so `SALE_PAYMENT` wins over `SALE`
const KEYS = Object.keys(MODULE_LABEL).sort((a, b) => b.length - a.length);

/** Opening balances can only be replaced/reset by the account workflow that owns their snapshot. */
const isOpeningBalanceJournal = (journal = {}) =>
  journal.transactionType === JOURNAL_SOURCE.OPENING_BALANCE || journal.sourceType === JOURNAL_SOURCE.OPENING_BALANCE;

/** Legacy opening reversals have no sourceType, but do retain their transaction type. */
const journalSourceType = (journal = {}) =>
  isOpeningBalanceJournal(journal) ? JOURNAL_SOURCE.OPENING_BALANCE : journal.sourceType || null;

/**
 * Name of the module that posted the journal, or 'Manual' when a user created it.
 * @param {String|null} sourceType
 * @returns {String}
 */
const getSourceLabel = (sourceType) => {
  if (!sourceType) return 'Manual';
  const value = String(sourceType);
  const key = KEYS.find((k) => value === k || value.startsWith(`${k}_`));
  return key ? MODULE_LABEL[key] : value;
};

/**
 * Modules a journal can come from, for the filter and the grouping of the general journal. A module covers every
 * `sourceType` that starts with one of its prefixes (`SALE`, `SALE_PAYMENT`, ...).
 */
const MODULE_GROUPS = [
  { key: 'sale', label: 'Penjualan', prefixes: ['SALE'] },
  { key: 'purchase', label: 'Pembelian', prefixes: ['PURCHASE'] },
  { key: 'stock', label: 'Gudang', prefixes: ['STOCK'] },
  { key: 'asset', label: 'Aset', prefixes: ['ASSET'] },
  { key: 'petty_cash', label: 'Kas Kecil', prefixes: ['PETTY_CASH'] },
  { key: 'bank_reconciliation', label: 'Rekonsiliasi Bank', prefixes: ['BANK_RECONCILIATION'] },
  { key: 'opening_balance', label: 'Saldo Awal', prefixes: ['OPENING_BALANCE'] },
  { key: 'period_closing', label: 'Tutup Periode', prefixes: ['PERIOD_CLOSING'] },
];
const MANUAL_MODULE = { key: 'manual', label: 'Manual' };
const OTHER_MODULE_KEY = 'other';
const MODULE_KEYS = [...MODULE_GROUPS.map((group) => group.key), MANUAL_MODULE.key, OTHER_MODULE_KEY];

const belongsTo = (group, value) => group.prefixes.some((prefix) => value === prefix || value.startsWith(`${prefix}_`));
const prefixPattern = (prefixes) => `^(${prefixes.join('|')})(_|$)`;

/**
 * Module that posted the journal.
 * @param {String|null} sourceType
 * @returns {{key: String, label: String}} `manual` when a user created it, `other` when the source is not known
 */
const getModule = (sourceType) => {
  if (!sourceType) return { ...MANUAL_MODULE };
  const value = String(sourceType);
  const group = MODULE_GROUPS.find((item) => belongsTo(item, value));
  return group ? { key: group.key, label: group.label } : { key: OTHER_MODULE_KEY, label: value };
};

/**
 * Mongo condition on `sourceType` for a module key.
 * @param {String} key one of MODULE_KEYS
 * @returns {Object|null} null when the key is not a module
 */
const getModuleFilter = (key) => {
  if (key === MANUAL_MODULE.key)
    return { $and: [{ $or: [{ sourceType: null }, { sourceType: '' }] }, { transactionType: { $ne: 'OPENING_BALANCE' } }] };
  if (key === 'opening_balance')
    return { $or: [{ sourceType: { $regex: '^OPENING_BALANCE(_|$)' } }, { transactionType: 'OPENING_BALANCE' }] };
  if (key === OTHER_MODULE_KEY) {
    // eslint-disable-next-line security/detect-non-literal-regexp
    const known = new RegExp(prefixPattern(MODULE_GROUPS.flatMap((group) => group.prefixes)));
    return { sourceType: { $nin: [null, ''], $not: known } };
  }
  const group = MODULE_GROUPS.find((item) => item.key === key);
  return group ? { sourceType: { $regex: prefixPattern(group.prefixes) } } : null;
};

/**
 * The journal of a sale return: it is voided together with its return (menu Retur Penjualan), never on its own.
 * @param {String|null} sourceType
 * @returns {Boolean}
 */
const isSaleReturnSource = (sourceType) => sourceType === JOURNAL_SOURCE.SALE_RETURN;

/**
 * The journals of a sales invoice and of its payment: voided together with the invoice (void) or the payment (delete),
 * never on their own, otherwise the invoice and its balance would no longer match the ledger.
 * @param {String|null} sourceType
 * @returns {Boolean}
 */
const isSaleInvoiceSource = (sourceType) => sourceType === JOURNAL_SOURCE.SALE;
const isSalePaymentSource = (sourceType) => sourceType === JOURNAL_SOURCE.SALE_PAYMENT;

module.exports = {
  JOURNAL_SOURCE,
  isOpeningBalanceJournal,
  journalSourceType,
  MODULE_LABEL,
  MODULE_GROUPS,
  MODULE_KEYS,
  getSourceLabel,
  getModule,
  getModuleFilter,
  isSaleReturnSource,
  isSaleInvoiceSource,
  isSalePaymentSource,
};
