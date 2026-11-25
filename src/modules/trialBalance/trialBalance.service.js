const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const settingService = require('../setting/setting.service');
const { buildTrialBalance } = require('./trialBalance.calc');

/**
 * Trial balance of a site for a period (layout of the PRO-GL "TRIAL BALANCE" sheet).
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @param {string[]} [params.accountIds] only these accounts (a head account stands for its sub accounts)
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

  const totalsPipeline = (dateMatch) => [
    // the closing journal of a period zeroes the nominal accounts; the trial balance is the one before closing
    { $match: { site: siteId, deleted: false, transactionDate: dateMatch, transactionType: { $ne: 'CLOSING' } } },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ];
  const [openingRows, periodRows] = await Promise.all([
    JournalTransactionDetail.aggregate(totalsPipeline({ $lt: start })),
    JournalTransactionDetail.aggregate(totalsPipeline({ $gte: start, $lte: end })),
  ]);
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit }]));

  const { entries, totals, balancing, profit } = buildTrialBalance({
    accounts,
    openingById: toMap(openingRows),
    periodById: toMap(periodRows),
    accountIds,
    precision,
  });
  // totals cover every account, only the accounts are paged
  const { items, pagination } = paginateRows(entries, page, limit);

  return {
    period,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    accounts: items,
    totals,
    balancing,
    profit,
    pagination,
  };
};
