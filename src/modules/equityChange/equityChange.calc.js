/**
 * Pure calculations of the statement of changes in equity (no database), so they can be unit tested.
 * Layout follows the "Perubahan modal" sheet of the PRO-GL report: equity at the start of the period per equity
 * account, profit of the period, and equity at the end of the period. The sheet has no row for equity postings inside
 * the period (capital injection, dividend, ...); they are added as their own section so the end balance is right.
 * Amounts are credit - debit: equity grows on the credit side, a contra equity account (e.g. prive) reduces it.
 */
const { isHeadAccount, getNormalBalance, rollUpBalances } = require('../account/account.hierarchy');
const { P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

const EQUITY_CATEGORY_ID = 'EKU';

const categoryIdOf = (account) => `${(account.category && account.category.categoryID) || ''}`.trim().toUpperCase();
const creditNet = (totals) => (totals ? (totals.credit || 0) - (totals.debit || 0) : 0);

const accountInfo = (account) => {
  const isHead = isHeadAccount(account);
  return {
    id: account._id,
    accountNumber: account.accountNumber,
    name: account.name,
    category: account.category,
    isContra: !!account.isContra,
    isHead,
    isPostable: !isHead,
    normalBalance: getNormalBalance(account),
  };
};

/**
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts of the site with `_id`, `accountNumber`, `name`, `category`,
 *   `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>} params.openingById every posting before the period
 * @param {Map<string, {debit: number, credit: number}>} params.periodById postings in the period, without the closing
 *   journal (it only moves the profit into retained earnings, which the profit row already shows)
 * @param {number} [params.precision=2] decimal places of the amounts (general settings); totals add up the raw amounts
 *   and are rounded at the end
 * @returns {{opening: Object, profit: number, movements: Object, closing: number}}
 */
const buildEquityChange = ({ accounts, openingById, periodById, precision = DEFAULT_PRECISION }) => {
  const round = (value) => roundMoney(value, precision);
  const sorted = [...accounts].sort((a, b) =>
    String(a.accountNumber).localeCompare(String(b.accountNumber), undefined, { numeric: true })
  );
  const equity = sorted.filter((account) => categoryIdOf(account) === EQUITY_CATEGORY_ID);
  const profitLoss = sorted.filter((account) => P_AND_L_CATEGORY_IDS.includes(categoryIdOf(account)));
  const openingRolled = rollUpBalances(sorted, openingById);
  const periodRolled = rollUpBalances(sorted, periodById);
  const key = (account) => String(account._id);

  // totals add the own postings of every account once (a head repeats its sub accounts)
  const sumOwn = (list, byId) => list.reduce((sum, account) => sum + creditNet(byId.get(key(account))), 0);

  const openingAccounts = equity.map((account) => ({
    account: accountInfo(account),
    amount: round(creditNet(openingRolled.get(key(account)))),
  }));
  // profit of earlier periods that has not been closed into retained earnings yet is still equity
  const priorProfit = sumOwn(profitLoss, openingById);
  const openingTotal = sumOwn(equity, openingById) + priorProfit;

  const profit = sumOwn(profitLoss, periodById);

  const movementAccounts = equity
    .filter((account) => !isHeadAccount(account))
    .map((account) => ({ account: accountInfo(account), amount: round(creditNet(periodRolled.get(key(account)))) }))
    .filter((entry) => entry.amount !== 0);
  const movementTotal = sumOwn(equity, periodById);

  return {
    opening: { accounts: openingAccounts, priorProfit: round(priorProfit), total: round(openingTotal) },
    profit: round(profit),
    movements: { accounts: movementAccounts, total: round(movementTotal) },
    closing: round(openingTotal + profit + movementTotal),
  };
};

module.exports = { EQUITY_CATEGORY_ID, buildEquityChange };
