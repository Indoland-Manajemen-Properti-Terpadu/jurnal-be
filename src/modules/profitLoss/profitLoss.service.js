const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { buildAccountTree, buildHeadOf, getAncestorIds, getDescendantIds } = require('../account/account.hierarchy');
const { resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const { roundMoney, roundAll } = require('../../utils/money');
const settingService = require('../setting/setting.service');
const { buildProfitLoss, buildRows, labelsOf, P_AND_L_CATEGORY_IDS } = require('./profitLoss.calc');

/**
 * Profit & loss of a site for a period (layout of the PRO-GL "PROFIT LOSS" sheet).
 * @param {Object} params
 * @param {string} params.site site id
 * @param {string} [params.period] this_month | last_month | this_quarter | this_year | custom (default)
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @param {string[]} [params.accountIds] only these accounts (a head account stands for its sub accounts)
 * @param {string} [params.lang] `id` or `en`: one language for every text; without it the texts of the sheet
 * @param {number} [params.page=1] page of rows
 * @param {number} [params.limit] rows per page; omitted = all rows (exports)
 * @returns {Promise<{period: string, startDate: string, endDate: string, precision: number, sections: Array<{key: string, title: string, total: number}>, summary: Object, rows: Array<Object>, pagination: Object}>}
 */
module.exports.getProfitLoss = async ({
  site,
  period = 'custom',
  startDate,
  endDate,
  accountIds,
  lang,
  page = 1,
  limit = null,
}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const { startDate: start, endDate: end } = resolvePeriod(period, { startDate, endDate });

  const categories = await CategoryAccount.find({ categoryID: { $in: P_AND_L_CATEGORY_IDS } }, '_id')
    .setOptions({ autopopulate: false })
    .lean();

  const [accounts, allAccounts, precision] = await Promise.all([
    Account.find({ site: siteId, deleted: false, category: { $in: categories.map((c) => c._id) } })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .lean(),
    Account.find({ site: siteId, deleted: false }, 'accountNumber name subAccount')
      .setOptions({ autopopulate: false })
      .lean(),
    settingService.getDecimalPrecision(site),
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

  const rows = await JournalTransactionDetail.aggregate([
    {
      $match: {
        site: siteId,
        deleted: false,
        account: { $in: reportAccounts.map((a) => a._id) },
        transactionDate: { $gte: start, $lte: end },
        // the closing journal of a period zeroes the nominal accounts; the report is the one before closing
        transactionType: { $ne: 'CLOSING' },
      },
    },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);
  const totalsById = new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit }]));

  const report = buildProfitLoss({ accounts: reportAccounts, totalsById, headPathOf });
  // totals cover every row, only the rows are paged; amounts are rounded to the precision of the site here, after the
  // totals were added up from the raw balances
  const { items, pagination } = paginateRows(buildRows({ ...report, lang, precision }), page, limit);
  return {
    period,
    startDate: moment(start).format('YYYY-MM-DD'),
    endDate: moment(end).format('YYYY-MM-DD'),
    lang: lang || null,
    precision,
    sections: report.sections.map(({ key, total }) => ({
      key,
      title: labelsOf(lang).sections[key],
      total: roundMoney(total, precision),
    })),
    summary: roundAll(report.summary, precision),
    rows: items,
    pagination,
  };
};
