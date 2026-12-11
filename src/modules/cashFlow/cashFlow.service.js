const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JOURNAL_SOURCE } = require('../asset/asset.constant');
const { Account } = require('../account/account.model');
const { resolvePeriod } = require('../../utils/reportFilter');
const settingService = require('../setting/setting.service');
const { buildCashFlow } = require('./cashFlow.calc');

/**
 * Cash flow statement (indirect method) of a site for a period.
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @returns {Promise<Object>}
 */
module.exports.getCashFlow = async ({ site, period = 'custom', startDate, endDate }) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const { startDate: start, endDate: end } = resolvePeriod(period, { startDate, endDate });

  const [accounts, { precision, negativeFormat }] = await Promise.all([
    Account.find({ site: siteId, deleted: false })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .lean(),
    settingService.getReportNumberFormat(site),
  ]);

  const totalsPipeline = (match) => [
    { $match: { site: siteId, deleted: false, ...match } },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ];
  const [openingRows, periodRows] = await Promise.all([
    JournalTransactionDetail.aggregate(totalsPipeline({ transactionDate: { $lt: start } })),
    JournalTransactionDetail.aggregate(
      totalsPipeline({ transactionDate: { $gte: start, $lte: end }, transactionType: { $ne: 'CLOSING' } })
    ),
  ]);
  // lines of the asset disposal journals of the period; the detail lines do not point back to their journal
  const disposalJournals = await JournalTransaction.find({ site: siteId, sourceType: JOURNAL_SOURCE.DISPOSAL })
    .select('transactionDetail')
    .lean();
  const disposalRows = await JournalTransactionDetail.aggregate(
    totalsPipeline({
      _id: { $in: disposalJournals.flatMap((j) => j.transactionDetail) },
      transactionDate: { $gte: start, $lte: end },
      transactionType: { $ne: 'CLOSING' },
    })
  );
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit }]));

  return {
    period,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    ...buildCashFlow({
      accounts,
      openingById: toMap(openingRows),
      periodById: toMap(periodRows),
      disposalById: toMap(disposalRows),
      precision,
    }),
  };
};
