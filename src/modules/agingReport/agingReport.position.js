const moment = require('moment-timezone');
const logger = require('../../config/logger');
const { APP_TIMEZONE } = require('../purchaseBill/purchaseBill.aging');
const { normalize } = require('../../utils/reportTags');
const { reportBounds } = require('./agingReport.calc');
const cache = require('./agingReport.cache');
const service = require('./agingReport.service');
const { getTodayReceivablePosition, readsInvoiceBalances } = require('./agingReport.today');

/**
 * The open invoices of a report date, calculated once for every view of the page and every export.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {{ asOf?: string, tagIds?: string|string[], untagged?: boolean }} options
 * @returns {Promise<Object>} shared object: read it, do not change it
 */
const getPosition = (site, kind, options = {}) => {
  const { asOf, end } = reportBounds(options.asOf);
  const { ids: tagIds, untagged } = normalize(options.tagIds, options.untagged);
  const request = { asOf, tagIds, untagged };
  const fromBalances = readsInvoiceBalances(kind, request);
  // yesterday's "today" was read from invoice balances: the same date must be rebuilt from the ledger now
  const key = [asOf, fromBalances ? 'balances' : 'ledger', [...tagIds].sort().join(), untagged].join('|');
  return cache.reuse(
    key,
    String(site),
    kind,
    () => (fromBalances ? getTodayReceivablePosition(site) : service.getPosition(site, kind, request)),
    asOf < reportBounds().asOf ? end : undefined
  );
};

// One at a time for the whole server: these share the worker thread with the reports users are waiting for.
let preparing = Promise.resolve();

/**
 * Calculate the past dates of the period choices (end of last month, end of last year) after today's report was
 * sent, so choosing them answers at once. Does nothing for a date that is still current.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @returns {Promise<void>}
 */
const prepareUsualDates = (site, kind) => {
  const today = moment.tz(APP_TIMEZONE);
  ['month', 'year'].forEach((unit) => {
    const asOf = today.clone().startOf(unit).subtract(1, 'day').format('YYYY-MM-DD');
    preparing = preparing
      .then(() => getPosition(site, kind, { asOf }))
      .catch((error) => logger.warn(`Aging report could not be prepared: ${error.message}`));
  });
  return preparing;
};

module.exports = { getPosition, prepareUsualDates };
