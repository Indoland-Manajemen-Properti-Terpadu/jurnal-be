const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { JournalTransaction } = require('../journal/journal.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { CompanyProfile } = require('../companyProfile/companyProfile.model');
const settingService = require('../setting/setting.service');
const { buildProfitLoss } = require('../profitLoss/profitLoss.calc');
const { roundMoney } = require('../../utils/money');
const { headPathResolver, buildPeriodLines, buildBalanceSheet } = require('./balanceSheet.calc');
const { COMPARE, resolveComparison, defaultStartDate } = require('./balanceSheet.compare');
const reportTags = require('../../utils/reportTags');

/** Posted debit and credit of every account up to the cut-off date. */
const loadTotals = async (siteId, cutoffDate, detailIds, tagMatch = {}) => {
  // Closing journals transfer profit to equity without releasing the underlying fund restriction.
  const restricted = { $and: [{ $ne: ['$transactionType', 'CLOSING'] }, '$isRestricted'] };
  const unclosed = { $ne: ['$transactionType', 'CLOSING'] };
  const net = { $subtract: [{ $ifNull: ['$credit', 0] }, { $ifNull: ['$debit', 0] }] };
  const inYear = { $gte: ['$transactionDate', moment(cutoffDate).startOf('year').toDate()] };
  const yearActivity = { $and: [inYear, unclosed] };
  const yearClosing = { $and: [inYear, { $eq: ['$transactionType', 'CLOSING'] }] };
  const rows = await JournalTransactionDetail.aggregate([
    {
      $match: {
        ...postingFilter(detailIds),
        ...tagMatch,
        site: siteId,
        deleted: false,
        transactionDate: { $lte: cutoffDate },
      },
    },
    {
      $group: {
        _id: '$account',
        yearDebit: { $sum: { $cond: [yearActivity, '$debit', 0] } },
        yearCredit: { $sum: { $cond: [yearActivity, '$credit', 0] } },
        yearClosingNet: { $sum: { $cond: [yearClosing, net, 0] } },
        restrictedNet: { $sum: { $cond: [restricted, net, 0] } },
        nonClosingNet: { $sum: { $cond: [unclosed, net, 0] } },
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
};

const countJournals = (siteId, cutoffDate, journalIds, journalMatch = {}) =>
  JournalTransaction.countDocuments({
    _id: { $nin: journalIds },
    site: siteId,
    deleted: false,
    transactionDate: { $lte: cutoffDate },
    ...journalMatch,
  });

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
  tagIds,
  untagged,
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
  const tagFilter = await reportTags.resolve(site, tagIds, untagged);
  const journalMatch = tagFilter.selected ? { transactionDetail: { $in: tagFilter.detailIds } } : {};
  const [{ precision: sitePrecision, negativeFormat }, accounts, categories, totals, journalCount, profile] =
    await Promise.all([
      settingService.getReportNumberFormat(site),
      Account.find(
        { site: siteId, deleted: false },
        'accountNumber name category subAccount isContra isArchived isBankAccount depositMaturityDate'
      )
        .setOptions({ autopopulate: false })
        .lean(),
      CategoryAccount.find({}, 'categoryID name isDebit').setOptions({ autopopulate: false }).lean(),
      loadTotals(siteId, cutoffDate, detailIds, tagFilter.match),
      countJournals(siteId, cutoffDate, journalIds, journalMatch),
      CompanyProfile.findOne({ site: siteId }, 'is_profit').lean(),
    ]);
  const precision = Math.max(2, sitePrecision);
  accounts.sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)));

  // Postings sit on sub accounts. Each line says which head account it belongs to (`headAccountId`, the direct head,
  // and `headPath`, every head from the top level down), and `headAccounts` holds the subtotal of every head at every
  // level, so the report can nest sub accounts under their heads without counting a head twice.
  const headPathOf = headPathResolver(accounts);
  const categoriesById = new Map(categories.map((category) => [String(category._id), category]));
  const profitAccounts = accounts.map((account) => ({ ...account, category: categoriesById.get(String(account.category)) }));
  const linesOf = (totalsById, asOf) => {
    const period = buildPeriodLines({
      asOf,
      accounts,
      categoriesById,
      totalsById,
      headPathOf,
      nonprofit: profile?.is_profit === false,
      includeAll: showZero,
    });
    const yearTotals = new Map(
      Array.from(totalsById, ([id, row]) => [id, { debit: row.yearDebit, credit: row.yearCredit }])
    );
    const profit = (values) => buildProfitLoss({ accounts: profitAccounts, totalsById: values }).summary.profitAfterTax;
    return {
      ...period,
      date: moment(asOf).format('YYYY-MM-DD'),
      netProfit: profit(totalsById),
      currentYearProfit: profit(yearTotals),
    };
  };

  let compareLines = null;
  let compareJournalCount = null;
  if (comparison) {
    const [compareTotals, journals] = await Promise.all([
      loadTotals(siteId, comparison.endDate, detailIds, tagFilter.match),
      countJournals(siteId, comparison.endDate, journalIds, journalMatch),
    ]);
    compareLines = linesOf(compareTotals, comparison.endDate);
    compareJournalCount = journals;
  }

  const currentPeriod = linesOf(totals, cutoffDate);
  const report = buildBalanceSheet({
    current: currentPeriod,
    compare: compareLines,
    precision,
    showZero,
    summary,
  });

  return {
    startDate: moment(periodStart).format('YYYY-MM-DD'),
    endDate: moment(cutoffDate).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    tagLabels: tagFilter.labels,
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
    priorYearProfit: roundMoney(
      currentPeriod.netProfit - currentPeriod.currentYearProfit - currentPeriod.yearClosingNet,
      precision
    ),
  };
};
