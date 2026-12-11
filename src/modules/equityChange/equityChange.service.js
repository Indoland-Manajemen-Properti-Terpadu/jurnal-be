const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { resolvePeriod } = require('../../utils/reportFilter');
const settingService = require('../setting/setting.service');
const { buildEquityChange } = require('./equityChange.calc');

/**
 * Statement of changes in equity of a site for a period (layout of the PRO-GL "Perubahan modal" sheet).
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @returns {Promise<Object>}
 */
module.exports.getEquityChange = async ({ site, period = 'custom', startDate, endDate }) => {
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
    // closed periods: their profit already sits in retained earnings, so the closing journal counts here
    JournalTransactionDetail.aggregate(totalsPipeline({ transactionDate: { $lt: start } })),
    JournalTransactionDetail.aggregate(
      totalsPipeline({ transactionDate: { $gte: start, $lte: end }, transactionType: { $ne: 'CLOSING' } })
    ),
  ]);
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit }]));

  return {
    period,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    ...buildEquityChange({ accounts, openingById: toMap(openingRows), periodById: toMap(periodRows), precision }),
  };
};
