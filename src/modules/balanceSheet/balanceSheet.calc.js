const { buildHeadOf, getAncestorIds, idOf } = require('../account/account.hierarchy');

const HEAD_SECTIONS = ['assets', 'liabilities', 'equity'];

/**
 * Head accounts above every account, from the top level head down to the direct head.
 * @param {Array<Object>} accounts accounts of the site with `_id`, `accountNumber`, `name`, `subAccount`
 * @returns {(accountId: *) => Array<{accountId: *, accountNumber: string, accountName: string}>}
 */
const headPathResolver = (accounts) => {
  const headOf = buildHeadOf(accounts);
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  return (accountId) =>
    getAncestorIds(idOf(accountId), headOf)
      .reverse()
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((head) => ({ accountId: head._id, accountNumber: head.accountNumber, accountName: head.name }));
};

/**
 * Subtotal of every head account: the raw balances of all accounts below it, at every level. Each head says which head
 * it sits under (`parentAccountId`) and its level (`depth`, 0 = top level), so the report can nest the subtotals.
 * @param {Array<{section: string, balance: number, headPath: Array<Object>}>} items account lines of the report
 * @returns {Array<Object>} sorted by account number; balances are raw, the caller rounds them
 */
const accumulateHeadTotals = (items) => {
  const totals = new Map();
  items
    .filter((item) => HEAD_SECTIONS.includes(item.section) && item.headPath && item.headPath.length > 0)
    .forEach((item) => {
      item.headPath.forEach((head, depth) => {
        const key = String(head.accountId);
        const total = totals.get(key) || {
          accountId: head.accountId,
          accountNumber: head.accountNumber,
          accountName: head.accountName,
          section: item.section,
          parentAccountId: depth > 0 ? item.headPath[depth - 1].accountId : null,
          depth,
          balance: 0,
        };
        total.balance += item.balance || 0;
        totals.set(key, total);
      });
    });
  return [...totals.values()].sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)));
};

module.exports = { headPathResolver, accumulateHeadTotals };
