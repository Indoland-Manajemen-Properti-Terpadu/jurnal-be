/**
 * Pure calculations of the trial balance (no database), so they can be unit tested.
 * Layout follows the "TRIAL BALANCE" sheet of the PRO-GL report: opening balance, movement of the period (the sheet
 * calls it "Jurnal Penyesuaian"), closing balance, and the closing balance split in profit & loss and balance sheet.
 * Every amount is a signed net (debit - credit) until it is split in a debit and a credit column. The rows show only
 * the side that has an amount (see `sheetCell`); the totals are plain numbers.
 */
const { isHeadAccount, getNormalBalance, buildAccountTree, getDescendantIds } = require('../account/account.hierarchy');
const { P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

const COLUMN = {
  OPENING: 'opening',
  MOVEMENT: 'movement',
  CLOSING: 'closing',
  PROFIT_LOSS: 'profitLoss',
  BALANCE_SHEET: 'balanceSheet',
};
const COLUMNS = Object.values(COLUMN);

const ZERO = { debit: 0, credit: 0 };
const raw = (value) => value;

/**
 * @param {number} net signed net (debit - credit)
 * @param {Function} round rounding of the cells (`raw` for the cells that are added up into the totals)
 * @returns {{debit: number, credit: number}} the net in a debit and a credit column
 */
const split = (net, round) => ({ debit: round(Math.max(net, 0)), credit: round(Math.max(-net, 0)) });

/**
 * A cell pair as the sheet shows it: only the side that has an amount is filled, the other side is empty (null). An
 * account without a balance shows 0 on its normal side; a group that may stay empty (movement) shows nothing.
 */
const sheetCell = (cell, account, showZero) => {
  if (cell.debit > 0) return { debit: cell.debit, credit: null };
  if (cell.credit > 0) return { debit: null, credit: cell.credit };
  if (!showZero) return { debit: null, credit: null };
  return getNormalBalance(account) === 'debit' ? { debit: 0, credit: null } : { debit: null, credit: 0 };
};

const isProfitLoss = (account) =>
  P_AND_L_CATEGORY_IDS.includes(`${(account.category && account.category.categoryID) || ''}`.trim().toUpperCase());

// same shape as the `account` of a general ledger entry
const accountInfo = (account) => ({
  id: account._id,
  accountNumber: account.accountNumber,
  name: account.name,
  category: account.category,
  isContra: !!account.isContra,
  isHead: isHeadAccount(account),
  normalBalance: getNormalBalance(account),
});

const net = (totals) => (totals ? (totals.debit || 0) - (totals.credit || 0) : 0);

/**
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts of the site (all of them: heads need their sub accounts) with
 *   `_id`, `accountNumber`, `name`, `category`, `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>} params.openingById postings before the period, per account
 * @param {Map<string, {debit: number, credit: number}>} params.periodById postings in the period, per account
 * @param {string[]} [params.accountIds] only these accounts; a head account stands for itself and its sub accounts
 * @param {number} [params.precision=2] decimal places of the amounts (general settings); the totals add up the raw
 *   amounts and are rounded at the end
 * @returns {{entries: Array<Object>, totals: Object, balancing: Object, profit: number}}
 */
const buildTrialBalance = ({ accounts, openingById, periodById, accountIds, precision = DEFAULT_PRECISION }) => {
  const round = (value) => roundMoney(value, precision);
  const sorted = [...accounts].sort((a, b) =>
    String(a.accountNumber).localeCompare(String(b.accountNumber), undefined, { numeric: true })
  );
  const { childrenOf } = buildAccountTree(sorted);
  const key = (account) => String(account._id);

  let selected = sorted;
  if (accountIds && accountIds.length > 0) {
    const wanted = new Set(accountIds.flatMap((id) => [String(id), ...getDescendantIds(id, childrenOf)]));
    selected = sorted.filter((account) => wanted.has(key(account)));
  }

  // own nets of an account, and the nets of a head: its own plus those of all its sub accounts
  const own = (account) => ({
    [COLUMN.OPENING]: net(openingById.get(key(account))),
    [COLUMN.MOVEMENT]: net(periodById.get(key(account))),
  });
  const withClosing = (nets) => ({ ...nets, [COLUMN.CLOSING]: nets[COLUMN.OPENING] + nets[COLUMN.MOVEMENT] });
  const byId = new Map(sorted.map((account) => [key(account), account]));
  const rolledUp = (account) =>
    [key(account), ...getDescendantIds(key(account), childrenOf)]
      .map((id) => own(byId.get(id)))
      .reduce(
        (sum, nets) => ({
          [COLUMN.OPENING]: sum[COLUMN.OPENING] + nets[COLUMN.OPENING],
          [COLUMN.MOVEMENT]: sum[COLUMN.MOVEMENT] + nets[COLUMN.MOVEMENT],
        }),
        { [COLUMN.OPENING]: 0, [COLUMN.MOVEMENT]: 0 }
      );

  const columnsOf = (nets, account, roundCell) => {
    const closing = nets[COLUMN.CLOSING];
    const pl = isProfitLoss(account);
    return {
      [COLUMN.OPENING]: split(nets[COLUMN.OPENING], roundCell),
      [COLUMN.MOVEMENT]: split(nets[COLUMN.MOVEMENT], roundCell),
      [COLUMN.CLOSING]: split(closing, roundCell),
      [COLUMN.PROFIT_LOSS]: pl ? split(closing, roundCell) : null,
      [COLUMN.BALANCE_SHEET]: pl ? null : split(closing, roundCell),
    };
  };

  const entries = selected.map((account) => {
    // rounded before `sheetCell` picks the side, so float noise of the sums does not show as an amount
    const cells = columnsOf(withClosing(rolledUp(account)), account, round);
    return {
      account: accountInfo(account),
      ...Object.fromEntries(
        COLUMNS.map((column) => [column, cells[column] && sheetCell(cells[column], account, column !== COLUMN.MOVEMENT)])
      ),
    };
  });

  // Totals count every posting once: a head repeats its sub accounts, so only the own nets are added up. A column
  // total is the sum of the debit cells and the sum of the credit cells, as in the sheet.
  const totals = Object.fromEntries(COLUMNS.map((column) => [column, { ...ZERO }]));
  selected.forEach((account) => {
    const cells = columnsOf(withClosing(own(account)), account, raw);
    COLUMNS.forEach((column) => {
      if (!cells[column]) return;
      totals[column].debit += cells[column].debit;
      totals[column].credit += cells[column].credit;
    });
  });
  COLUMNS.forEach((column) => {
    totals[column].debit = round(totals[column].debit);
    totals[column].credit = round(totals[column].credit);
  });

  // profit of the period = credit - debit of the profit & loss columns; it is the amount that makes both the profit &
  // loss and the balance sheet columns balance (row below the totals in the sheet)
  const profit = round(totals[COLUMN.PROFIT_LOSS].credit - totals[COLUMN.PROFIT_LOSS].debit);
  const balancing = {
    [COLUMN.PROFIT_LOSS]: { debit: Math.max(profit, 0), credit: Math.max(-profit, 0) },
    [COLUMN.BALANCE_SHEET]: { debit: Math.max(-profit, 0), credit: Math.max(profit, 0) },
  };

  return { entries, totals, balancing, profit };
};

module.exports = { COLUMN, COLUMNS, buildTrialBalance };
