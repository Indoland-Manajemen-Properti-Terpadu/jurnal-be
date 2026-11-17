/**
 * Pure calculations of the general ledger (no database), so they can be unit tested.
 * Amounts are raw; a balance is compared at the precision of the site (sums of decimals leave float noise).
 */
const { getNormalBalance, NORMAL_BALANCE } = require('../account/account.hierarchy');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

const ZERO = { debit: 0, credit: 0, count: 0 };

const sumTotals = (ids, totalsById) =>
  ids.reduce((sum, id) => {
    const own = totalsById.get(id) || ZERO;
    return { debit: sum.debit + own.debit, credit: sum.credit + own.credit, count: sum.count + own.count };
  }, ZERO);

/**
 * Opening balance, period totals and closing balance of every account, without the transactions.
 * A head account sums its own and its sub accounts' postings. An account is listed when it has transactions in the
 * period or a balance brought forward (an account that nets to zero during the period is still listed).
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts with `_id`, `category.isDebit`, `isContra`
 * @param {Map<string, string[]>} params.memberIds account id → itself and its descendants
 * @param {Map<string, {debit: number, credit: number}>} params.openingById postings before the period, per account
 * @param {Map<string, {debit: number, credit: number, count: number}>} params.periodById postings in the period, per account
 * @param {number} [params.precision=2] decimal places of the site: a balance that rounds to 0 counts as no balance
 * @returns {Array<Object>} entries in the order of `accounts`
 */
const summarizeAccounts = ({ accounts, memberIds, openingById, periodById, precision = DEFAULT_PRECISION }) =>
  accounts.map((account) => {
    const key = String(account._id);
    const members = memberIds.get(key) || [key];
    const isDebitNormal = getNormalBalance(account) === NORMAL_BALANCE.DEBIT;
    // balance on the normal balance side of the account (a contra account is already flipped)
    const balanceOf = (debit, credit) => (isDebitNormal ? debit - credit : credit - debit);
    const opening = sumTotals(members, openingById);
    const period = sumTotals(members, periodById);
    const openingBalance = balanceOf(opening.debit, opening.credit);
    return {
      account,
      key,
      members,
      isHead: members.length > 1,
      normalBalance: isDebitNormal ? NORMAL_BALANCE.DEBIT : NORMAL_BALANCE.CREDIT,
      openingBalance,
      periodDebit: period.debit,
      periodCredit: period.credit,
      transactionCount: period.count,
      closingBalance: balanceOf(opening.debit + period.debit, opening.credit + period.credit),
      visible: period.count > 0 || roundMoney(openingBalance, precision) !== 0,
      balanceOf,
    };
  });

/**
 * Grand totals of the listed accounts. Every posting is counted once: a head account repeats its sub accounts, and a
 * posting that sits on a head account itself is still counted.
 * @param {Array<Object>} entries listed entries (all pages)
 * @param {Map<string, {debit: number, credit: number}>} periodById
 * @returns {{periodDebitTotal: number, periodCreditTotal: number}}
 */
const grandTotals = (entries, periodById) => {
  const counted = [...new Set(entries.flatMap((entry) => entry.members))];
  const total = sumTotals(counted, periodById);
  return { periodDebitTotal: total.debit, periodCreditTotal: total.credit };
};

/**
 * @param {Array} list
 * @param {number} [page=1]
 * @param {number} [limit] omitted = everything on one page
 * @returns {{items: Array, pagination: {page: number, limit: number, totalAccounts: number, totalPages: number}}}
 */
const paginate = (list, page = 1, limit = null) => {
  const totalAccounts = list.length;
  if (!limit) {
    return { items: list, pagination: { page: 1, limit: totalAccounts, totalAccounts, totalPages: 1 } };
  }
  const totalPages = Math.max(1, Math.ceil(totalAccounts / limit));
  return {
    items: list.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalAccounts, totalPages },
  };
};

/**
 * Transactions of one entry with the running balance, starting at its opening balance.
 * A head account lists the transactions of its sub accounts, each row says which one.
 * @param {Object} entry from `summarizeAccounts`
 * @param {Array<Object>} rows postings of the entry's members, any order
 * @param {Map<string, {accountNumber: string, name: string}>} infoById
 * @returns {Array<Object>}
 */
const buildTransactions = (entry, rows, infoById) => {
  const ordered = [...rows].sort(
    (a, b) => new Date(a.transactionDate) - new Date(b.transactionDate) || new Date(a.createdAt) - new Date(b.createdAt)
  );
  let running = entry.openingBalance;
  return ordered.map((row) => {
    running += entry.balanceOf(row.debit || 0, row.credit || 0);
    const sub = infoById.get(String(row.account)) || {};
    return {
      transactionDate: row.transactionDate,
      transactionNumber: row.transactionNumber,
      referenceNumber: row.referenceNumber || null,
      description: row.description,
      notes: row.notes,
      debit: row.debit || 0,
      credit: row.credit || 0,
      balance: running,
      journalId: row.journalId,
      ...(entry.isHead ? { account: { id: row.account, accountNumber: sub.accountNumber, name: sub.name } } : {}),
    };
  });
};

module.exports = { summarizeAccounts, grandTotals, paginate, buildTransactions };
