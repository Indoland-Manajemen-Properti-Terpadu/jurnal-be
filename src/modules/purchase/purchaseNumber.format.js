/** The default number of a purchase (and sale, stock) document: pure, no mongoose. */
const { DEFAULT_NUMBER_PREFIX, PURCHASE_NUMBER_TYPES, EXPENSE_NUMBER_TYPES } = require('./purchase.constant');

/**
 * Document types whose default number restarts every month: every purchase document (`FPPBJ/2026/11/0001`), the sale
 * quote and order (`PNW/2026/11/0001`), and the sale return (`PRO/RTR/202611/00001`).
 */
const MONTHLY_NUMBER_TYPES = [
  ...PURCHASE_NUMBER_TYPES,
  'saleQuote',
  'saleOrder',
  'saleReturn',
  'stockTransfer',
  'stockOpname',
  'stockOpening',
  ...EXPENSE_NUMBER_TYPES,
];

/**
 * Default number of a document when the site has no number format for it.
 * @param {string} type
 * @param {string} year - `YYYY`
 * @param {string} month - `MM`
 * @param {number} seq - counter of the month (or of the year for a yearly type)
 * @returns {string}
 */
const formatDefaultNumber = (type, year, month, seq) => {
  if (type === 'saleReturn') return `PRO/RTR/${year}${month}/${String(seq).padStart(5, '0')}`;
  if (MONTHLY_NUMBER_TYPES.includes(type)) {
    return `${DEFAULT_NUMBER_PREFIX[type]}/${year}/${month}/${String(seq).padStart(4, '0')}`;
  }
  return `${DEFAULT_NUMBER_PREFIX[type]}/${year}/${String(seq).padStart(5, '0')}`;
};

module.exports = { formatDefaultNumber, MONTHLY_NUMBER_TYPES };
