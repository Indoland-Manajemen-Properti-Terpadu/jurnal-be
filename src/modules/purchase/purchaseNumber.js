const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { NumberFormat } = require('../setting/setting.model');
const { DEFAULT_NUMBER_PREFIX, PURCHASE_NUMBER_TYPES, EXPENSE_NUMBER_TYPES } = require('./purchase.constant');

const APP_TIMEZONE = 'Asia/Jakarta';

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

/** Counter used when a site has no active number format for a document (per month or per year, see above). */
const purchaseSequenceSchema = mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
});

const PurchaseSequence = mongoose.models.PurchaseSequence || mongoose.model('PurchaseSequence', purchaseSequenceSchema);

/**
 * Next number of a purchase document. The counter is incremented atomically (unlike
 * `settingService.generateNextNumber`), so concurrent creates never get the same number.
 * Uses the site's active number format of the type (Settings > Number format) and falls back to
 * `<PREFIX>/<year>/<month>/<4 digit sequence>` (restarting each month) for the types in `MONTHLY_NUMBER_TYPES`
 * (e.g. `FPPBJ/2026/11/0001`), else `<PREFIX>/<year>/<5 digit sequence>`.
 * @param {string|ObjectId} siteId
 * @param {string} type - one of `PURCHASE_NUMBER_TYPES`
 * @param {Object} [options]
 * @param {ClientSession} [options.session]
 * @returns {Promise<string>}
 */
const generatePurchaseNumber = async (siteId, type, { session } = {}) => {
  const format = await NumberFormat.findOneAndUpdate(
    { site: siteId, type, status: 'active' },
    { $inc: { currentNumber: 1 } },
    // the document before the increment holds the number to use now
    { new: false, session: session || null }
  );
  if (format) {
    return format.generateNumber();
  }

  const now = moment.tz(APP_TIMEZONE);
  const year = now.format('YYYY');
  const month = now.format('MM');
  const period = MONTHLY_NUMBER_TYPES.includes(type) ? `${year}-${month}` : year;
  const counter = await PurchaseSequence.findOneAndUpdate(
    { _id: `${siteId}:${type}:${period}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session: session || null }
  );
  return formatDefaultNumber(type, year, month, counter.seq);
};

module.exports = { generatePurchaseNumber, formatDefaultNumber, PurchaseSequence };
