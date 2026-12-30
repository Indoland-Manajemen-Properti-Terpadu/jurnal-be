const moment = require('moment');
const mongoose = require('mongoose');
const { CompanyProfile } = require('../companyProfile/companyProfile.model');
const { buildFunds, fundPeriod } = require('./profitLoss.funds');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { loadClosingDetailIds } = require('../journal/journal.closing');
const { JournalTransaction } = require('../journal/journal.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { buildAccountTree, buildHeadOf, getAncestorIds, getDescendantIds } = require('../account/account.hierarchy');
const { getSourceLabel } = require('../journal/journal.source');
const { resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const { roundMoney, roundAll } = require('../../utils/money');
const config = require('../../config/config');
const settingService = require('../setting/setting.service');
const reportTags = require('../../utils/reportTags');
const {
  buildProfitLoss,
  buildRows,
  buildStatement,
  labelsOf,
  periodLabel,
  INCOME_TAX_ACCOUNT_NUMBERS,
  P_AND_L_CATEGORY_IDS,
} = require('./profitLoss.calc');

/** Account numbers of the income tax expense section: the configured ones, else those of the default chart of accounts. */
const incomeTaxAccountNumbers = () =>
  config.incomeTaxAccountNumbers && config.incomeTaxAccountNumbers.length > 0
    ? config.incomeTaxAccountNumbers
    : INCOME_TAX_ACCOUNT_NUMBERS;

/** The profit & loss accounts of a site with their category. */
const loadAccounts = async (siteId) => {
  const categories = await CategoryAccount.find({ categoryID: { $in: P_AND_L_CATEGORY_IDS } }, '_id')
    .setOptions({ autopopulate: false })
    .lean();
  return Account.find({ site: siteId, deleted: false, category: { $in: categories.map((c) => c._id) } })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
    .lean();
};

/**
 * Postings per account of a range.
 * @param {Object} params
 * @param {mongoose.Types.ObjectId} params.siteId
 * @param {Date|null} params.start null = from the first journal of the site (balance sheet)
 * @param {Date} params.end
 * @param {Array<mongoose.Types.ObjectId>} params.accountIds
 * @param {boolean} [params.includeClosing] the closing journal of a period zeroes the nominal accounts; the report of a
 *   period is the one before closing, the balance sheet needs them to carry last year's profit to retained earnings
 * @returns {Promise<Map<string, {debit: number, credit: number}>>}
 */
const loadTotals = async ({
  siteId,
  start,
  end,
  accountIds,
  includeClosing = false,
  detailIds = [],
  split = false,
  activityOnly = false,
  tagMatch = {},
}) => {
  const closingFilter = includeClosing ? {} : { transactionType: { $ne: 'CLOSING' } };
  const rows = await JournalTransactionDetail.aggregate([
    {
      $match: {
        ...postingFilter(detailIds),
        ...tagMatch,
        site: siteId,
        deleted: false,
        account: { $in: accountIds },
        transactionDate: start ? { $gte: start, $lte: end } : { $lte: end },
        ...(activityOnly
          ? { isOpeningBalance: { $ne: true }, transactionType: { $nin: ['CLOSING', 'OPENING_BALANCE'] } }
          : closingFilter),
      },
    },
    {
      $group: {
        _id: '$account',
        ...(split
          ? {
              restrictedDebit: { $sum: { $cond: ['$isRestricted', '$debit', 0] } },
              restrictedCredit: { $sum: { $cond: ['$isRestricted', '$credit', 0] } },
            }
          : {}),
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
};

/**
 * How many journals the report was built from, per module (`sourceType`), for the footnote of §5.4. Only journals with contributing nominal lines are counted, including original and reversal entries
 * when their postings are part of the selected range. Internal opening-balance reversals are excluded
 * together with the replaced snapshot, consistently with the report amounts.
 * @returns {Promise<{journalCount: number, modules: Object}>}
 */
const loadJournalStats = async ({ siteId, start, end, accountIds, detailIds = [], activityOnly = false, tagMatch = {} }) => {
  const sourceLines =
    accountIds || Object.keys(tagMatch).length
      ? await JournalTransactionDetail.find({
          ...postingFilter(detailIds),
          ...tagMatch,
          site: siteId,
          deleted: false,
          ...(accountIds ? { account: { $in: accountIds } } : {}),
          transactionDate: { $gte: start, $lte: end },
          ...(activityOnly
            ? { isOpeningBalance: { $ne: true }, transactionType: { $nin: ['CLOSING', 'OPENING_BALANCE'] } }
            : { transactionType: { $ne: 'CLOSING' } }),
          $or: [{ debit: { $gt: 0 } }, { credit: { $gt: 0 } }],
        })
          .setOptions({ autopopulate: false })
          .distinct('_id')
      : null;
  const rows = await JournalTransaction.aggregate([
    {
      $match: {
        site: siteId,
        deleted: false,
        transactionDate: { $gte: start, $lte: end },
        ...(sourceLines ? { transactionDetail: { $in: sourceLines } } : { status: { $ne: 'VOID' } }),
        ...(activityOnly
          ? { transactionType: { $nin: ['OPENING_BALANCE', 'CLOSING'] }, isOpeningBalance: { $ne: true } }
          : { $nor: [{ transactionType: 'OPENING_BALANCE', status: 'REVERSAL' }], transactionType: { $ne: 'CLOSING' } }),
      },
    },
    { $group: { _id: '$sourceType', count: { $sum: 1 } } },
  ]);
  const modules = {};
  let journalCount = 0;
  rows.forEach(({ _id, count }) => {
    const label = getSourceLabel(_id);
    modules[label] = (modules[label] || 0) + count;
    journalCount += count;
  });
  return { journalCount, modules };
};

/**
 * Profit & loss of a site for a period (layout of the PRO-GL "PROFIT LOSS" sheet, plus the income statement of PRO-131
 * in `statement`).
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @param {Date|string} [params.compareStartDate] start of the comparison range (optional)
 * @param {Date|string} [params.compareEndDate] end of the comparison range (optional)
 * @param {string[]} [params.accountIds] only these accounts (a head account stands for its sub accounts)
 * @param {string} [params.lang] `id` or `en`: one language for every text; without it the texts of the sheet
 * @param {number} [params.page=1] page of rows
 * @param {number} [params.limit] rows per page; omitted = all rows (exports)
 * @returns {Promise<Object>} the sheet (`sections`, `summary`, `rows`, `pagination`) and `statement`
 *   (`current` and `compare`: sections per account, totals, journal count per module)
 */
module.exports.loadJournalStats = loadJournalStats;

module.exports.getProfitLoss = async ({
  site,
  period = 'custom',
  startDate,
  endDate,
  compareStartDate,
  compareEndDate,
  accountIds,
  tagIds,
  untagged,
  lang,
  page = 1,
  limit = null,
}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const { startDate: start, endDate: end } = resolvePeriod(period, { startDate, endDate });
  const compare =
    compareStartDate && compareEndDate
      ? {
          start: moment(compareStartDate).startOf('day').toDate(),
          end: moment(compareEndDate).endOf('day').toDate(),
        }
      : null;

  const [accounts, allAccounts, { precision, negativeFormat }, profile] = await Promise.all([
    loadAccounts(siteId),
    Account.find({ site: siteId, deleted: false }, 'accountNumber name subAccount')
      .setOptions({ autopopulate: false })
      .lean(),
    settingService.getReportNumberFormat(site),
    CompanyProfile.findOne({ site: siteId }, 'is_profit').lean(),
  ]);

  let reportAccounts = accounts;
  if (accountIds && accountIds.length > 0) {
    const { childrenOf } = buildAccountTree(allAccounts);
    const wanted = new Set(accountIds.flatMap((id) => [String(id), ...getDescendantIds(id, childrenOf)]));
    reportAccounts = accounts.filter((a) => wanted.has(String(a._id)));
  }

  // every head above an account, top level first (nested hierarchy)
  const headOf = buildHeadOf(allAccounts);
  const byId = new Map(allAccounts.map((a) => [String(a._id), a]));
  const headPathOf = (id) =>
    getAncestorIds(id, headOf)
      .reverse()
      .map((headId) => byId.get(headId))
      .filter(Boolean);

  const [{ detailIds }, closingDetailIds] = await Promise.all([
    loadSupersededOpeningBalance(JournalTransaction, siteId),
    loadClosingDetailIds(JournalTransaction, siteId),
  ]);
  const tagFilter = await reportTags.resolve(site, tagIds, untagged);
  const ids = reportAccounts.map((a) => a._id);
  const taxNumbers = incomeTaxAccountNumbers();
  const split = profile?.is_profit === false;
  const reserve = allAccounts.find((a) => a.accountNumber === '3-10001');
  const activity = {
    siteId,
    accountIds: ids,
    detailIds: [...detailIds, ...closingDetailIds],
    split,
    activityOnly: true,
    tagMatch: tagFilter.match,
  };
  const reserveAt = async (from, to) => {
    if (!split || !reserve) return false;
    const [balance] = await JournalTransactionDetail.aggregate([
      {
        $match: {
          site: siteId,
          deleted: false,
          account: reserve._id,
          ...postingFilter(detailIds),
          ...tagFilter.match,
          transactionDate: { $lte: to },
        },
      },
      {
        $group: {
          _id: null,
          debit: { $sum: '$debit' },
          credit: { $sum: '$credit' },
          active: { $max: { $gte: ['$transactionDate', from] } },
        },
      },
    ]);
    return balance && (balance.active || balance.debit !== balance.credit);
  };
  const [totalsById, stats, compareTotals, compareStats, reserveNow, reserveBefore] = await Promise.all([
    loadTotals({ ...activity, start, end }),
    loadJournalStats({ ...activity, start, end }),
    compare ? loadTotals({ ...activity, ...compare }) : null,
    compare ? loadJournalStats({ ...activity, ...compare }) : null,
    reserveAt(start, end),
    compare && reserveAt(compare.start, compare.end),
  ]);

  const report = buildProfitLoss({
    accounts: reportAccounts,
    totalsById,
    headPathOf,
    incomeTaxAccountNumbers: taxNumbers,
  });
  const comparison =
    compare &&
    buildProfitLoss({
      accounts: reportAccounts,
      totalsById: compareTotals,
      headPathOf,
      incomeTaxAccountNumbers: taxNumbers,
    });
  const funds = split
    ? buildFunds(
        fundPeriod(report, totalsById, precision),
        comparison && fundPeriod(comparison, compareTotals, precision),
        reserveNow || reserveBefore,
        lang,
        precision
      )
    : undefined;
  const statementOf = (built, from, to, counts) => ({
    from: moment(from).format('YYYY-MM-DD'),
    to: moment(to).format('YYYY-MM-DD'),
    label:
      lang === 'en'
        ? `${moment(from).locale('en').format('D MMM YYYY')} – ${moment(to).locale('en').format('D MMM YYYY')}`
        : periodLabel(from, to),
    ...buildStatement({ ...built, precision }),
    totalIncome: roundMoney(built.summary.totalRevenue + built.summary.totalOtherIncome, precision),
    totalExpenses: roundMoney(
      built.summary.totalDirectCost + built.summary.totalOpex + built.summary.totalOtherExpense + built.summary.totalTaxes,
      precision
    ),
    journal_count: counts.journalCount,
    modules: counts.modules,
  });

  // totals cover every row, only the rows are paged; amounts are rounded to the precision of the site here, after the
  // totals were added up from the raw balances
  const { items, pagination } = paginateRows(buildRows({ ...report, lang, precision }), page, limit);
  return {
    period,
    is_profit: !split,
    funds,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    lang: lang || null,
    precision,
    negativeFormat,
    tagLabels: tagFilter.labels,
    sections: report.sections.map(({ key, total }) => ({
      key,
      title: labelsOf(lang).sections[key],
      total: roundMoney(total, precision),
    })),
    summary: roundAll(report.summary, precision),
    rows: items,
    pagination,
    statement: {
      current: statementOf(report, start, end, stats),
      compare: compare ? statementOf(comparison, compare.start, compare.end, compareStats) : null,
    },
  };
};

/**
 * Net profit after tax of a site, with the same calculation as the profit & loss report (§3.4 of the specification), so
 * that "Laba Tahun Berjalan" of the balance sheet can never differ from the report.
 * @param {Object} params
 * @param {string} params.site site id
 * @param {Date|string} [params.startDate] omitted = every journal up to `endDate` (balance sheet)
 * @param {Date|string} params.endDate
 * @param {boolean} [params.includeClosing] include the closing journals: the balance sheet needs them, because they
 *   move the profit of the closed periods to retained earnings
 * @returns {Promise<number>} raw (not rounded) net profit after tax
 */
module.exports.getNetProfit = async ({ site, startDate, endDate, includeClosing = false }) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const accounts = await loadAccounts(siteId);
  const [{ detailIds }, closingDetailIds] = await Promise.all([
    loadSupersededOpeningBalance(JournalTransaction, siteId),
    includeClosing ? [] : loadClosingDetailIds(JournalTransaction, siteId),
  ]);
  const totalsById = await loadTotals({
    siteId,
    start: startDate ? moment(startDate).startOf('day').toDate() : null,
    end: moment(endDate).endOf('day').toDate(),
    accountIds: accounts.map((a) => a._id),
    includeClosing,
    detailIds: [...detailIds, ...closingDetailIds],
  });
  const { summary } = buildProfitLoss({
    accounts,
    totalsById,
    incomeTaxAccountNumbers: incomeTaxAccountNumbers(),
  });
  return summary.profitAfterTax;
};
