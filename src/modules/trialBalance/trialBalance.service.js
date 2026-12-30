const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { JournalTransaction } = require('../journal/journal.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { loadClosingDetailIds } = require('../journal/journal.closing');
const { Account } = require('../account/account.model');
const { resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const settingService = require('../setting/setting.service');
const { loadJournalStats } = require('../profitLoss/profitLoss.service');
const { buildTrialBalance, buildStatement } = require('./trialBalance.calc');
const reportTags = require('../../utils/reportTags');

/**
 * Trial balance of a site for a period (layout of the PRO-GL "TRIAL BALANCE" sheet).
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @param {string[]} [params.accountIds] only these accounts (a head account stands for its sub accounts)
 * @param {boolean} [params.allAccounts=false] `statement` lists every account, also those without an amount
 * @param {number} [params.page=1] page of accounts
 * @param {number} [params.limit] accounts per page; omitted = all accounts (exports)
 * @returns {Promise<Object>}
 */
module.exports.getTrialBalance = async ({
  site,
  period = 'custom',
  startDate,
  endDate,
  accountIds,
  tagIds,
  untagged,
  allAccounts = false,
  page = 1,
  limit = null,
}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const { startDate: start, endDate: end } = resolvePeriod(period, { startDate, endDate });

  const [accounts, { precision, negativeFormat }] = await Promise.all([
    Account.find({ site: siteId, deleted: false })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .lean(),
    settingService.getReportNumberFormat(site),
  ]);

  const [supersededOpening, closingDetailIds] = await Promise.all([
    loadSupersededOpeningBalance(JournalTransaction, siteId),
    loadClosingDetailIds(JournalTransaction, siteId),
  ]);
  const tagFilter = await reportTags.resolve(site, tagIds, untagged);
  const detailIds = [...supersededOpening.detailIds, ...closingDetailIds];
  const totalsPipeline = (dateMatch) => [
    // the closing journal of a period zeroes the nominal accounts; the trial balance is the one before closing
    {
      $match: {
        ...postingFilter(detailIds),
        ...tagFilter.match,
        site: siteId,
        deleted: false,
        transactionDate: dateMatch,
        transactionType: { $ne: 'CLOSING' },
      },
    },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
        lines: { $sum: 1 },
      },
    },
  ];
  // profit & loss accounts open with the postings since 1 January only (§3.2): the earlier years are the third query
  const yearStart = moment(start).startOf('year').toDate();
  const [openingRows, periodRows, priorYearRows, stats] = await Promise.all([
    JournalTransactionDetail.aggregate(totalsPipeline({ $lt: start })),
    JournalTransactionDetail.aggregate(totalsPipeline({ $gte: start, $lte: end })),
    JournalTransactionDetail.aggregate(totalsPipeline({ $lt: yearStart })),
    loadJournalStats({ siteId, start, end, tagMatch: tagFilter.match }),
  ]);
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit }]));

  const inputs = {
    accounts,
    openingById: toMap(openingRows),
    periodById: toMap(periodRows),
    priorYearById: toMap(priorYearRows),
    accountIds,
    precision,
  };
  const { entries, totals, balancing, profit } = buildTrialBalance(inputs);
  const statement = buildStatement({
    ...inputs,
    allAccounts,
    linesById: new Map(periodRows.map((r) => [String(r._id), r.lines])),
  });
  // totals cover every account, only the accounts are paged
  const { items, pagination } = paginateRows(entries, page, limit);

  return {
    period,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    tagLabels: tagFilter.labels,
    accounts: items,
    totals,
    balancing,
    profit,
    pagination,
    // PRO-135 §4.1: rows per category, imbalance of the three column pairs and the journals behind them
    statement: {
      from: moment(start).format('YYYY-MM-DD'),
      to: moment(end).format('YYYY-MM-DD'),
      ...statement,
      journal_count: stats.journalCount,
      modules: stats.modules,
    },
  };
};
