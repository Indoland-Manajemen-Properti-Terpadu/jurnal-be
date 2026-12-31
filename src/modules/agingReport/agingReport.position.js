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

const PREPARE_DELAY_MS = 5 * 1000;
const waiting = new Map();
let timer = null;
let preparing = Promise.resolve();

const prepareNext = async () => {
  const [key, request] = waiting.entries().next().value || [];
  if (!request) return;
  waiting.delete(key);
  try {
    await getPosition(request.site, request.kind, { asOf: request.asOf });
  } catch (error) {
    logger.warn(`Aging report could not be prepared: ${error.message}`);
  }
  // a user asked for a report meanwhile: the timer was set again and continues later
  if (!timer) await prepareNext();
};

const prepareLater = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    preparing = preparing.then(prepareNext);
  }, PREPARE_DELAY_MS);
  timer.unref();
};

/**
 * Calculate the past dates of the period choices (end of last month, end of last year) once the user has been
 * reading a report for a few seconds, so choosing them answers at once. They share the worker thread with the
 * reports users wait for: every new request puts them off, and they run one at a time for the whole server.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 */
const prepareUsualDates = (site, kind) => {
  const today = moment.tz(APP_TIMEZONE);
  ['month', 'year'].forEach((unit) => {
    const asOf = today.clone().startOf(unit).subtract(1, 'day').format('YYYY-MM-DD');
    waiting.set(`${site}|${kind}|${asOf}`, { site, kind, asOf });
  });
  prepareLater();
};

module.exports = { getPosition, prepareUsualDates };
