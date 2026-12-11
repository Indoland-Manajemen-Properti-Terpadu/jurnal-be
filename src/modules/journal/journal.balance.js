/**
 * Running balance of one account, computed when read (pure, no mongoose).
 * Same order and sum as the general ledger: every non-deleted posting of the account,
 * sorted by transaction date then creation time, in the account's normal balance direction.
 * Stored `JournalTransactionDetail.balance` snapshots follow insert order, so they go wrong
 * for back-dated journals, voids, and journals that post twice to one account; do not use them.
 */
const { computeBalance } = require('../account/account.hierarchy');

const idOf = (detail) => String(detail._id || detail.id);

const compareDetails = (a, b) =>
  new Date(a.transactionDate) - new Date(b.transactionDate) ||
  new Date(a.createdAt) - new Date(b.createdAt) ||
  idOf(a).localeCompare(idOf(b));

/**
 * @param {Array<{_id, debit, credit, transactionDate, createdAt}>} details postings of the account
 * @param {Object} account account with `category.isDebit` and `isContra`
 * @returns {Map<string, {balance: number, position: number}>} balance after each posting
 */
const computeRunningBalances = (details, account) => {
  const result = new Map();
  let running = 0;
  [...details].sort(compareDetails).forEach((detail, position) => {
    running += computeBalance(detail.debit, detail.credit, account);
    result.set(idOf(detail), { balance: running, position });
  });
  return result;
};

/**
 * Balance after the last posting of one journal on the account (a journal may post to it more than once).
 * @param {Array<string>} detailIds the journal's postings on the account
 * @param {Map} runningById from `computeRunningBalances`
 * @returns {number}
 */
const balanceAfterJournal = (detailIds, runningById) => {
  let last = null;
  detailIds.forEach((id) => {
    const entry = runningById.get(String(id));
    if (entry && (!last || entry.position > last.position)) last = entry;
  });
  return last ? last.balance : 0;
};

/**
 * Impact of each line on the stored account amount, plus the amount after each line.
 * Lines on the same account are applied one after another so none is lost.
 * @param {Array<{debit, credit}>} lines lines of one account, in journal order
 * @param {Object} account
 * @param {number} startAmount stored amount before this journal
 * @returns {{total: number, balances: Array<number>}}
 */
const applyLinesToAmount = (lines, account, startAmount) => {
  let running = Number(startAmount) || 0;
  let total = 0;
  const balances = lines.map((line) => {
    const impact = computeBalance(line.debit, line.credit, account);
    total += impact;
    running += impact;
    return running;
  });
  return { total, balances };
};

module.exports = { computeRunningBalances, balanceAfterJournal, applyLinesToAmount };
