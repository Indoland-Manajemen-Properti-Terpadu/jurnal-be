const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { JournalTransaction } = require('../journal/journal.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const settingService = require('../setting/setting.service');
const profitLossService = require('../profitLoss/profitLoss.service');
const { roundMoney } = require('../../utils/money');
const { headPathResolver, buildPeriodLines, buildBalanceSheet } = require('./balanceSheet.calc');
const { COMPARE, resolveComparison, defaultStartDate } = require('./balanceSheet.compare');

/** Posted debit and credit of every account up to the cut-off date. */
const loadTotals = async (siteId, cutoffDate, detailIds) => {
  const rows = await JournalTransactionDetail.aggregate([
    { $match: { ...postingFilter(detailIds), site: siteId, deleted: false, transactionDate: { $lte: cutoffDate } } },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), { debit: row.debit, credit: row.credit }]));
};

const countJournals = (siteId, cutoffDate, journalIds) =>
  JournalTransaction.countDocuments({
    _id: { $nin: journalIds },
    site: siteId,
    deleted: false,
    transactionDate: { $lte: cutoffDate },
  });

/** Keep the equity profit lines consistent with the income statement at each cut-off. */
const withProfit = async (period, site, cutoffDate) => {
  const [netProfit, currentYearProfit] = await Promise.all([
    profitLossService.getNetProfit({ site, endDate: cutoffDate, includeClosing: true }),
    profitLossService.getNetProfit({
      site,
      startDate: moment(cutoffDate).startOf('year').toDate(),
      endDate: cutoffDate,
    }),
  ]);
  return { ...period, netProfit, currentYearProfit };
};

/**
 * Balance sheet up to `endDate`, optionally compared with another date.
 * @param {Object} params
 * @param {string} params.site
 * @param {Date|string} params.endDate cut-off of the report
 * @param {Date|string} [params.startDate] start of the period, shown in headings (default: first day of the month)
 * @param {boolean} [params.showZero] list the accounts whose balance is 0 (all accounts that can be posted)
 * @param {boolean} [params.summary] only the categories
 * @param {string} [params.compare] none | previous_year | previous_period | custom
 * @param {Date|string} [params.compareStartDate] custom period
 * @param {Date|string} [params.compareEndDate] custom period
 * @returns {Promise<Object>}
 */
module.exports.getBalanceSheet = async ({
  site,
  endDate,
  startDate,
  showZero = false,
  summary = false,
  compare = COMPARE.NONE,
  compareStartDate,
  compareEndDate,
}) => {
  if (!site || !mongoose.Types.ObjectId.isValid(site)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid site id');
  }

  if (!endDate || !moment(endDate).isValid()) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid endDate');
  }

  const siteId = new mongoose.Types.ObjectId(site);
  const cutoffDate = moment(endDate).endOf('day').toDate();
  const periodStart = moment(startDate || defaultStartDate(endDate))
    .startOf('day')
    .toDate();

  let comparison = null;
  try {
    comparison = resolveComparison({
      mode: compare,
      startDate: periodStart,
      endDate: cutoffDate,
      compareStartDate,
      compareEndDate,
    });
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }

  const { detailIds, journalIds } = await loadSupersededOpeningBalance(JournalTransaction, siteId);
  const [{ precision, negativeFormat }, accounts, categories, totals, journalCount] = await Promise.all([
    settingService.getReportNumberFormat(site),
    Account.find({ site: siteId, deleted: false }, 'accountNumber name category subAccount isArchived')
      .setOptions({ autopopulate: false })
      .lean(),
    CategoryAccount.find({}, 'categoryID name isDebit').setOptions({ autopopulate: false }).lean(),
    loadTotals(siteId, cutoffDate, detailIds),
    countJournals(siteId, cutoffDate, journalIds),
  ]);
  accounts.sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)));

  // Postings sit on sub accounts. Each line says which head account it belongs to (`headAccountId`, the direct head,
  // and `headPath`, every head from the top level down), and `headAccounts` holds the subtotal of every head at every
  // level, so the report can nest sub accounts under their heads without counting a head twice.
  const headPathOf = headPathResolver(accounts);
  const categoriesById = new Map(categories.map((category) => [String(category._id), category]));
  const linesOf = (totalsById) =>
    buildPeriodLines({ accounts, categoriesById, totalsById, headPathOf, includeAll: showZero });

  let compareLines = null;
  let compareJournalCount = null;
  if (comparison) {
    const [compareTotals, journals] = await Promise.all([
      loadTotals(siteId, comparison.endDate, detailIds),
      countJournals(siteId, comparison.endDate, journalIds),
    ]);
    compareLines = linesOf(compareTotals);
    compareJournalCount = journals;
  }

  const [currentPeriod, comparePeriod] = await Promise.all([
    withProfit(linesOf(totals), site, cutoffDate),
    comparison ? withProfit(compareLines, site, comparison.endDate) : null,
  ]);
  const report = buildBalanceSheet({
    current: currentPeriod,
    compare: comparePeriod,
    precision,
    showZero,
    summary,
  });

  return {
    startDate: moment(periodStart).format('YYYY-MM-DD'),
    endDate: moment(cutoffDate).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    filters: { showZero, summary, compare },
    journalCount,
    comparison: comparison
      ? {
          mode: comparison.mode,
          startDate: moment(comparison.startDate).format('YYYY-MM-DD'),
          endDate: moment(comparison.endDate).format('YYYY-MM-DD'),
          journalCount: compareJournalCount,
        }
      : null,
    ...report,
    currentYearProfit: roundMoney(currentPeriod.currentYearProfit, precision),
    priorYearProfit: roundMoney(currentPeriod.netProfit - currentPeriod.currentYearProfit, precision),
  };
};
