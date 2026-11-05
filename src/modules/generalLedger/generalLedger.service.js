/* eslint-disable prettier/prettier */
const moment = require('moment');
const mongoose = require('mongoose');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { buildAccountTree, getDescendantIds, getNormalBalance, NORMAL_BALANCE } = require('../account/account.hierarchy');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');

/**
 * Get General Ledger data for a site within a date range, optionally filtered by account IDs.
 *
 * Strategy (performance-focused):
 * 1. Use MongoDB aggregation on JournalTransactionDetail for the period.
 * 2. Pre-compute opening balance (sum of all transactions before startDate) per account.
 * 3. Return each account with its transactions and running balance per row.
 *
 * @param {Object} filter
 * @param {string} filter.site
 * @param {Date|string} filter.startDate
 * @param {Date|string} filter.endDate
 * @param {string[]} [filter.accountIds]
 * @returns {Promise<Object>}
 */
module.exports.getGeneralLedger = async (filter) => {
  const { site, startDate, endDate, accountIds } = filter;
  const siteId = new mongoose.Types.ObjectId(site);
  const start = moment(startDate).startOf('day').toDate();
  const end = moment(endDate).endOf('day').toDate();

  // -- Build account filter --
  const accountMatch = { site: siteId, deleted: false };
  if (accountIds && accountIds.length > 0) {
    accountMatch._id = { $in: accountIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }

  const accounts = await Account.find(accountMatch)
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'name isDebit', options: { autopopulate: false } })
    .sort({ accountNumber: 1 })
    .lean();

  if (accounts.length === 0) {
    return { accounts: [], periodLockInfo: null, startDate, endDate };
  }

  // A head account has no postings of its own: it shows the transactions and the totals of its sub accounts.
  const siteAccounts = await Account.find({ site: siteId, deleted: false }, 'accountNumber name subAccount level')
    .setOptions({ autopopulate: false })
    .lean();
  const { childrenOf } = buildAccountTree(siteAccounts);
  const infoById = new Map(siteAccounts.map((a) => [a._id.toString(), a]));
  const memberIds = new Map(
    accounts.map((a) => {
      const key = a._id.toString();
      return [key, [key, ...getDescendantIds(key, childrenOf)]];
    })
  );
  const accountIdList = [...new Set([...memberIds.values()].flat())].map((id) => new mongoose.Types.ObjectId(id));

  // -- Opening balance aggregation (all transactions BEFORE startDate) --
  const openingAgg = await JournalTransactionDetail.aggregate([
    {
      $match: {
        account: { $in: accountIdList },
        site: siteId,
        transactionDate: { $lt: start },
        deleted: false,
      },
    },
    {
      $group: {
        _id: '$account',
        totalDebit: { $sum: '$debit' },
        totalCredit: { $sum: '$credit' },
      },
    },
  ]);

  const openingMap = {};
  openingAgg.forEach((r) => {
    openingMap[r._id.toString()] = { totalDebit: r.totalDebit, totalCredit: r.totalCredit };
  });

  // -- Period transactions aggregation --
  const periodDetails = await JournalTransactionDetail.aggregate([
    {
      $match: {
        account: { $in: accountIdList },
        site: siteId,
        transactionDate: { $gte: start, $lte: end },
        deleted: false,
      },
    },
    {
      $lookup: {
        from: 'journaltransactions',
        localField: '_id',
        foreignField: 'transactionDetail',
        as: 'journal',
        pipeline: [{ $match: { deleted: false } }, { $project: { transactionNumber: 1, notes: 1, transactionDate: 1 } }],
      },
    },
    {
      $unwind: { path: '$journal' },
    },
    {
      $sort: { transactionDate: 1, createdAt: 1 },
    },
    {
      $project: {
        account: 1,
        transactionDate: 1,
        description: 1,
        debit: 1,
        credit: 1,
        transactionNumber: '$journal.transactionNumber',
        notes: '$journal.notes',
        journalId: '$journal._id',
      },
    },
  ]);

  // Details of every account including its sub accounts (period details are already sorted by date)
  const detailByAccount = {};
  memberIds.forEach((ids, key) => {
    const members = new Set(ids);
    detailByAccount[key] = periodDetails.filter((d) => members.has(d.account.toString()));
  });

  // Check if any active lock/close period overlaps with the requested range
  const lockPeriod = await AccountingPeriod.findOne({
    site: siteId,
    isActive: true,
    deleted: false,
    startDate: { $lte: end },
    endDate: { $gte: start },
  }).lean();

  // Build result
  const result = accounts.map((account) => {
    const accountKey = account._id.toString();
    const members = memberIds.get(accountKey);
    const isHead = members.length > 1;
    const opening = members.reduce(
      (sum, id) => {
        const own = openingMap[id] || { totalDebit: 0, totalCredit: 0 };
        return { totalDebit: sum.totalDebit + own.totalDebit, totalCredit: sum.totalCredit + own.totalCredit };
      },
      { totalDebit: 0, totalCredit: 0 }
    );
    const isDebitNormal = getNormalBalance(account) === NORMAL_BALANCE.DEBIT;

    // balance on the normal balance side of the account (a contra account is already flipped)
    const calcBalance = (openDebit, openCredit) => (isDebitNormal ? openDebit - openCredit : openCredit - openDebit);
    const calcTransactionImpact = (debit, credit) => calcBalance(debit || 0, credit || 0);

    let runningBalance = calcBalance(opening.totalDebit, opening.totalCredit);
    const openingBalance = runningBalance;

    const transactions = (detailByAccount[accountKey] || []).map((d) => {
      runningBalance += calcTransactionImpact(d.debit, d.credit);

      return {
        transactionDate: d.transactionDate,
        transactionNumber: d.transactionNumber,
        description: d.description,
        notes: d.notes,
        debit: d.debit || 0,
        credit: d.credit || 0,
        balance: runningBalance,
        journalId: d.journalId,
        // a head account lists the transactions of its sub accounts: say which one
        ...(isHead
          ? {
              account: {
                id: d.account,
                accountNumber: (infoById.get(d.account.toString()) || {}).accountNumber,
                name: (infoById.get(d.account.toString()) || {}).name,
              },
            }
          : {}),
      };
    });

    if (runningBalance === 0) {
      // If no transactions and zero balance, skip this account
      return null;
    }

    const periodDebit = transactions.reduce((s, t) => s + t.debit, 0);
    const periodCredit = transactions.reduce((s, t) => s + t.credit, 0);

    return {
      account: {
        id: account._id,
        accountNumber: account.accountNumber,
        name: account.name,
        category: account.category,
        isContra: account.isContra,
        isHead,
        normalBalance: isDebitNormal ? NORMAL_BALANCE.DEBIT : NORMAL_BALANCE.CREDIT,
      },
      openingBalance,
      transactions,
      periodDebit,
      periodCredit,
      closingBalance: runningBalance,
    };
  });

  // Filter out accounts with no transactions and zero balance
  const filteredResult = result.filter((r) => r !== null);

  return {
    startDate,
    endDate,
    periodLockInfo: lockPeriod
      ? { name: lockPeriod.name, type: lockPeriod.type, startDate: lockPeriod.startDate, endDate: lockPeriod.endDate }
      : null,
    accounts: filteredResult,
    // a head account repeats its sub accounts: leave it out of the grand totals
    periodDebitTotal: filteredResult.filter((a) => !a.account.isHead).reduce((s, a) => s + a.periodDebit, 0),
    periodCreditTotal: filteredResult.filter((a) => !a.account.isHead).reduce((s, a) => s + a.periodCredit, 0),
  };
};
