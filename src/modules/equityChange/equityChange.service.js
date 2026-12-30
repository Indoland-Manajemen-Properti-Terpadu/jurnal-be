const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { JournalTransaction } = require('../journal/journal.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { Account } = require('../account/account.model');
const { AccountMapping } = require('../setting/setting.model');
const { CompanyProfile } = require('../companyProfile/companyProfile.model');
const { resolvePeriod } = require('../../utils/reportFilter');
const settingService = require('../setting/setting.service');
const { getBalanceSheet } = require('../balanceSheet/balanceSheet.service');
const { buildStatement } = require('./equityChange.statement');
const { P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const reportTags = require('../../utils/reportTags');

const day = (date) => moment(date).format('YYYY-MM-DD');

/** Link each equity leg to its source journal once, including ordinary reversals. */
const loadEntries = async (filter, ids) => {
  const lines = await JournalTransactionDetail.find(
    { ...filter, account: { $in: ids } },
    'account debit credit description transactionType isOpeningBalance transactionDate equityMovement'
  )
    .setOptions({ autopopulate: false })
    .lean();
  if (!lines.length) return [];
  const journals = await JournalTransaction.find(
    { site: filter.site, deleted: false, transactionDetail: { $in: lines.map((l) => l._id) } },
    'transactionDetail notes transactionNumber'
  )
    .setOptions({ autopopulate: false })
    .lean();
  const parents = new Map();
  journals.forEach((j) => j.transactionDetail.forEach((id) => parents.set(String(id), j)));
  return lines.map((line) => {
    const parent = parents.get(String(line._id));
    return {
      ...line,
      journal: parent ? String(parent._id) : null,
      journalNumber: parent?.transactionNumber,
      group: String(parent?._id || line._id),
      memo: [line.description, parent?.notes].filter(Boolean).join(' '),
      opening: line.isOpeningBalance || line.transactionType === 'OPENING_BALANCE',
    };
  });
};

const totals = async (filter) => {
  const rows = await JournalTransactionDetail.aggregate([
    { $match: filter },
    {
      $group: {
        _id: '$account',
        debit: { $sum: '$debit' },
        credit: { $sum: '$credit' },
        restrictedDebit: { $sum: { $cond: ['$isRestricted', '$debit', 0] } },
        restrictedCredit: { $sum: { $cond: ['$isRestricted', '$credit', 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
};

/** Changes in equity and net assets. The balance sheet controls both cutoffs independently. */
module.exports.getEquityChange = async ({
  site,
  period = 'custom',
  startDate,
  endDate,
  compareStartDate,
  compareEndDate,
  lang = 'id',
  view = 'summary',
  breakdown,
  tagIds,
  untagged,
}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const tagFilter = await reportTags.resolve(site, tagIds, untagged);
  const range = resolvePeriod(period, { startDate, endDate });
  const [accounts, format, { detailIds }, profile, mappingRows] = await Promise.all([
    Account.find({ site: siteId, deleted: false }, 'name accountNumber category subAccount isContra')
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .lean(),
    settingService.getReportNumberFormat(site),
    loadSupersededOpeningBalance(JournalTransaction, siteId),
    CompanyProfile.findOne({ site: siteId }, 'is_profit').lean(),
    AccountMapping.find(
      { site: siteId, key: { $in: ['opening_balance_equity', 'retained_earnings'] }, account: { $ne: null } },
      'key account'
    )
      .setOptions({ autopopulate: false })
      .lean(),
  ]);
  const mappings = Object.fromEntries(mappingRows.map((m) => [m.key, String(m.account)]));
  const nonprofit = profile?.is_profit === false;
  const equityIds = accounts.filter((a) => a.category?.categoryID === 'EKU').map((a) => a._id);
  const nominalIds = accounts.filter((a) => P_AND_L_CATEGORY_IDS.includes(a.category?.categoryID)).map((a) => a._id);
  const base = { site: siteId, deleted: false, ...postingFilter(detailIds), ...tagFilter.match };
  const load = async ({ startDate: start, endDate: end }) => {
    const previous = moment(start).subtract(1, 'day').endOf('day').toDate();
    const activity = { ...base, transactionDate: { $gte: start, $lte: end }, transactionType: { $ne: 'CLOSING' } };
    const [openingById, periodById, entries, sheet, initial, closingById, priorFunds] = await Promise.all([
      totals({ ...base, transactionDate: { $lt: start }, account: { $in: [...equityIds, ...nominalIds] } }),
      totals({
        ...activity,
        account: { $in: nominalIds },
        isOpeningBalance: { $ne: true },
        transactionType: { $nin: ['CLOSING', 'OPENING_BALANCE'] },
      }),
      loadEntries(activity, equityIds),
      getBalanceSheet({
        site,
        startDate: start,
        endDate: end,
        summary: true,
        compare: 'custom',
        compareStartDate: previous,
        compareEndDate: previous,
        tagIds,
        untagged,
      }),
      totals({
        ...activity,
        account: { $in: nominalIds },
        $or: [{ isOpeningBalance: true }, { transactionType: 'OPENING_BALANCE' }],
      }),
      totals({
        ...base,
        transactionDate: { $gte: start, $lte: end },
        transactionType: 'CLOSING',
        account: { $in: equityIds },
      }),
      nonprofit
        ? totals({
            ...base,
            transactionDate: { $lt: start },
            transactionType: { $ne: 'CLOSING' },
            account: { $in: nominalIds },
          })
        : null,
    ]);
    entries.forEach((line) => {
      const key = String(line.account);
      const total = periodById.get(key) || { debit: 0, credit: 0 };
      total.debit += line.debit || 0;
      total.credit += line.credit || 0;
      periodById.set(key, total);
    });
    const initialResult = Array.from(initial.values()).reduce((v, r) => v + r.credit - r.debit, 0);
    return buildStatement({
      accounts,
      mappings,
      openingById,
      periodById,
      entries,
      closingById,
      priorFunds,
      initialResult,
      sheet,
      nonprofit,
      lang,
      precision: format.precision,
      startDate: day(start),
      endDate: day(end),
    });
  };
  const [current, compare] = await Promise.all([
    load(range),
    compareStartDate && compareEndDate
      ? load(resolvePeriod('custom', { startDate: compareStartDate, endDate: compareEndDate }))
      : null,
  ]);
  const ranges = [];
  if (breakdown) {
    const cursor = moment(range.startDate).startOf(breakdown);
    while (cursor.isSameOrBefore(range.endDate)) {
      const end = moment.min(cursor.clone().endOf(breakdown), moment(range.endDate));
      ranges.push({ startDate: moment.max(cursor, moment(range.startDate)).toDate(), endDate: end.toDate() });
      cursor.add(1, breakdown);
    }
  }
  const periods = await Promise.all(ranges.map(load));
  return {
    ...current,
    ...format,
    tagLabels: tagFilter.labels,
    lang,
    period,
    breakdown,
    periods,
    view: current.tables[view] ? view : 'summary',
    compare,
  };
};
