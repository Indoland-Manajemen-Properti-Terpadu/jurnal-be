const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { NumberFormat } = require('../setting/setting.model');
const { DEFAULT_NUMBER_PREFIX } = require('./purchase.constant');

const APP_TIMEZONE = 'Asia/Jakarta';

/** Yearly counter used when a site has no active number format for a purchase document. */
const purchaseSequenceSchema = mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
});

const PurchaseSequence = mongoose.models.PurchaseSequence || mongoose.model('PurchaseSequence', purchaseSequenceSchema);

/**
 * Next number of a purchase document. The counter is incremented atomically (unlike
 * `settingService.generateNextNumber`), so concurrent creates never get the same number.
 * Uses the site's active number format of the type (Settings > Number format) and falls back to
 * `<PREFIX>-<year>-<5 digit sequence>`.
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

  const year = moment.tz(APP_TIMEZONE).format('YYYY');
  const counter = await PurchaseSequence.findOneAndUpdate(
    { _id: `${siteId}:${type}:${year}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session: session || null }
  );
  return `${DEFAULT_NUMBER_PREFIX[type]}-${year}-${String(counter.seq).padStart(5, '0')}`;
};

module.exports = { generatePurchaseNumber, PurchaseSequence };
