/* eslint-disable prettier/prettier */
const moment = require('moment');
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { JournalTransaction } = require('../journal/journal.model');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { Account } = require('../account/account.model');
const { isHeadAccount } = require('../account/account.hierarchy');
const { summarizeAccounts, grandTotals, paginate, buildTransactions } = require('./generalLedger.calc');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const settingService = require('../setting/setting.service');
const { roundMoney } = require('../../utils/money');
const reportTags = require('../../utils/reportTags');
const ApiError = require('../../utils/ApiError');
const reportPool = require('../../workers/report.pool');

const JOURNAL_LOOKUP_CHUNK = 10000;


/**
 * Period postings of the given accounts with the number, reference and notes of their journal.
 *
 * Two indexed reads instead of a `$lookup` per posting (which took 7-8 s for 15-30k postings): the postings, then
 * the journals holding them. A posting held by several journals gives one row per journal and a posting without a
 * journal is kept without journal fields, as `$unwind` with `preserveNullAndEmptyArrays` did.
 * @param {Object} match raw MongoDB filter on journal transaction details
 * @returns {Promise<Object[]>} rows sorted by transaction date and creation time
 */
const loadPeriodRows = async (match) => {
  const details = await JournalTransactionDetail.collection
    .find(match, {
      projection: { account: 1, transactionDate: 1, createdAt: 1, description: 1, debit: 1, credit: 1 },
    })
    .sort({ transactionDate: 1, createdAt: 1 })
    .toArray();
  if (details.length === 0) return [];

  const journalsByDetail = new Map();
  for (let index = 0; index < details.length; index += JOURNAL_LOOKUP_CHUNK) {
    const ids = details.slice(index, index + JOURNAL_LOOKUP_CHUNK).map((detail) => detail._id);
    // eslint-disable-next-line no-await-in-loop
    const journals = await JournalTransaction.collection
      .find(
        { transactionDetail: { $in: ids }, deleted: false },
        { projection: { transactionNumber: 1, referenceNumber: 1, notes: 1, transactionDetail: 1 } }
      )
      .toArray();
    const wanted = new Set(ids.map(String));
    journals.forEach((journal) => {
      (journal.transactionDetail || []).forEach((detailId) => {
        const key = String(detailId);
        if (!wanted.has(key)) return;
        if (!journalsByDetail.has(key)) journalsByDetail.set(key, []);
        journalsByDetail.get(key).push(journal);
      });
    });
  }

  return details.flatMap((detail) => {
    const journals = journalsByDetail.get(String(detail._id));
    if (!journals) return [detail];
    return journals.map((journal) => ({
      ...detail,
      transactionNumber: journal.transactionNumber,
      referenceNumber: journal.referenceNumber,
      notes: journal.notes,
      journalId: journal._id,
    }));
  });
};

/**
 * Get General Ledger data for a site within a date range, optionally filtered by account IDs.
 *
 * Strategy (performance-focused):
 * 1. Two aggregations give the opening balance (before startDate) and the period totals of every account, without rows.
 * 2. The listed accounts are paginated; only the rows of the accounts on the requested page are read.
 * 3. Grand totals cover every listed account, not only the page.
 *
 * @param {Object} filter
 * @param {string} filter.site
 * @param {Date|string} filter.startDate
 * @param {Date|string} filter.endDate
 * @param {string[]} [filter.accountIds]
 * @param {number} [filter.page=1] page of accounts
 * @param {number} [filter.limit] accounts per page; omitted = all accounts (exports)
 * @returns {Promise<Object>}
 */
const buildGeneralLedger = async (filter) => {
  const { site, startDate, endDate, accountIds, tagIds, untagged, page = 1, limit = null, rawAmounts = false, maxRows = null } = filter;
  const siteId = new mongoose.Types.ObjectId(site);
  const start = moment(startDate).startOf('day').toDate();
  const end = moment(endDate).endOf('day').toDate();
  const { detailIds } = await loadSupersededOpeningBalance(JournalTransaction, siteId);
  const tagFilter = await reportTags.resolve(site, tagIds, untagged);

  // -- Build account filter --
  const accountMatch = { site: siteId, deleted: false };
  if (accountIds && accountIds.length > 0) {
    accountMatch._id = { $in: accountIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }

  const [accounts, { precision, negativeFormat }] = await Promise.all([
    Account.find(accountMatch)
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'name isDebit', options: { autopopulate: false } })
      .sort({ accountNumber: 1 })
      .lean(),
    settingService.getReportNumberFormat(site),
  ]);
  // amounts and running balances are computed raw and rounded to the precision of the site only in the response
  const round = (value) => (rawAmounts ? value : roundMoney(value, precision));

  if (accounts.length === 0) {
    return {
      accounts: [],
      periodLockInfo: null,
      startDate,
      endDate,
      precision,
      negativeFormat,
      tagLabels: tagFilter.labels,
      ...paginate([], page, limit),
    };
  }

  // Head accounts are not listed: they have no postings of their own, their sub accounts are listed instead. Every
  // account counts only its own postings, so a head that still carries postings from before the head account
  // migration shows up with those (nothing is dropped from the report).
  const memberIds = new Map(accounts.map((a) => [a._id.toString(), [a._id.toString()]]));
  const infoById = new Map();
  const toObjectIds = (ids) => ids.map((id) => new mongoose.Types.ObjectId(id));
  const allMemberIds = toObjectIds([...new Set([...memberIds.values()].flat())]);

  // -- Opening balance (all postings BEFORE startDate) and period totals per account, no rows --
  const totalsPipeline = (dateMatch, withCount) => [
    {
      $match: {
        ...postingFilter(detailIds),
        ...tagFilter.match,
        account: { $in: allMemberIds },
        site: siteId,
        deleted: false,
        transactionDate: dateMatch,
      },
    },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
        ...(withCount ? { count: { $sum: 1 } } : {}),
      },
    },
  ];
  const [openingAgg, periodAgg] = await Promise.all([
    JournalTransactionDetail.aggregate(totalsPipeline({ $lt: start }, false)),
    JournalTransactionDetail.aggregate(totalsPipeline({ $gte: start, $lte: end }, true)),
  ]);
  const toMap = (rows) =>
    new Map(rows.map((r) => [r._id.toString(), { debit: r.debit, credit: r.credit, count: r.count || 0 }]));
  const openingById = toMap(openingAgg);
  const periodById = toMap(periodAgg);

  if (maxRows && [...periodById.values()].reduce((total, row) => total + row.count, 0) > maxRows) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Maksimal ${maxRows} baris untuk ekspor ini`);
  }

  const entries = summarizeAccounts({ accounts, memberIds, openingById, periodById, precision });
  const listed = entries.filter((entry) => entry.visible);
  const { items: pageEntries, pagination } = paginate(listed, page, limit);

  // -- Rows of the accounts on this page only --
  const pageMemberIds = toObjectIds([...new Set(pageEntries.flatMap((entry) => entry.members))]);
  const periodDetails = pageMemberIds.length
    ? await loadPeriodRows({
        ...postingFilter(detailIds),
        ...tagFilter.match,
        account: { $in: pageMemberIds },
        site: siteId,
        transactionDate: { $gte: start, $lte: end },
        deleted: false,
      })
    : [];
  const rowsByAccount = new Map();
  periodDetails.forEach((row) => {
    const key = row.account.toString();
    if (!rowsByAccount.has(key)) rowsByAccount.set(key, []);
    rowsByAccount.get(key).push(row);
  });

  // Check if any active lock/close period overlaps with the requested range
  const lockPeriod = await AccountingPeriod.findOne({
    site: siteId,
    isActive: true,
    deleted: false,
    startDate: { $lte: end },
    endDate: { $gte: start },
  }).lean();

  const result = pageEntries.map((entry) => {
    const rows = entry.members.flatMap((id) => rowsByAccount.get(id) || []);
    return {
      account: {
        id: entry.account._id,
        accountNumber: entry.account.accountNumber,
        name: entry.account.name,
        category: entry.account.category,
        isContra: entry.account.isContra,
        isHead: isHeadAccount(entry.account),
        normalBalance: entry.normalBalance,
      },
      openingBalance: round(entry.openingBalance),
      transactions: buildTransactions(entry, rows, infoById).map((t) => ({
        ...t,
        debit: round(t.debit),
        credit: round(t.credit),
        balance: round(t.balance),
      })),
      periodDebit: round(entry.periodDebit),
      periodCredit: round(entry.periodCredit),
      closingBalance: round(entry.closingBalance),
    };
  });
  const { periodDebitTotal, periodCreditTotal } = grandTotals(listed, periodById);

  return {
    startDate,
    endDate,
    precision,
    negativeFormat,
    tagLabels: tagFilter.labels,
    periodLockInfo: lockPeriod
      ? { name: lockPeriod.name, type: lockPeriod.type, startDate: lockPeriod.startDate, endDate: lockPeriod.endDate }
      : null,
    accounts: result,
    pagination,
    // grand totals of every listed account (all pages), each posting counted once
    periodDebitTotal: round(periodDebitTotal),
    periodCreditTotal: round(periodCreditTotal),
  };
};

/**
 * Same as `buildGeneralLedger`, run in a report worker thread when enabled so its work does not block other requests.
 * @param {Object} filter see `buildGeneralLedger`
 * @returns {Promise<Object>}
 */
const getGeneralLedger = (filter) =>
  reportPool.run('generalLedger', { filter }, () => buildGeneralLedger(filter));

module.exports.buildGeneralLedger = buildGeneralLedger;
module.exports.getGeneralLedger = getGeneralLedger;
