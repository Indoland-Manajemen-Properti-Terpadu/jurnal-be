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

// Laba Ditahan: the profit & loss of earlier years that no closing journal has moved yet is part of its opening balance
const RETAINED_EARNINGS_NUMBER = '3-10002';
const UNCATEGORIZED = 'Tanpa kategori';

const ZERO = { debit: 0, credit: 0 };
const raw = (value) => value;
const AMOUNTS = ['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'];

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
 * Opening nets per account (§3.2): a balance sheet account carries every posting before the period; a profit & loss
 * account only those since 1 January, and what the earlier years left on them moves to Laba Ditahan, so the opening
 * stays balanced and equals the balance sheet.
 * @param {Map<string, {debit: number, credit: number}>} priorYearById postings before 1 January of the period's year
 * @returns {Map<string, number>} signed net (debit - credit) per account id
 */
const openingNets = (accounts, openingById, priorYearById) => {
  const nets = new Map();
  let earlierProfit = 0;
  accounts.forEach((account) => {
    const id = String(account._id);
    let value = net(openingById.get(id));
    if (isProfitLoss(account)) {
      const earlier = net(priorYearById && priorYearById.get(id));
      value -= earlier;
      earlierProfit += earlier;
    }
    nets.set(id, value);
  });
  const retained = accounts.find((account) => account.accountNumber === RETAINED_EARNINGS_NUMBER);
  if (retained) nets.set(String(retained._id), nets.get(String(retained._id)) + earlierProfit);
  return nets;
};

/**
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts of the site (all of them: heads need their sub accounts) with
 *   `_id`, `accountNumber`, `name`, `category`, `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>} params.openingById postings before the period, per account
 * @param {Map<string, {debit: number, credit: number}>} params.periodById postings in the period, per account
 * @param {Map<string, {debit: number, credit: number}>} [params.priorYearById] postings before 1 January of the
 *   period's year, per account (§3.2); without it the profit & loss accounts keep every earlier posting
 * @param {string[]} [params.accountIds] only these accounts; a head account stands for itself and its sub accounts
 * @param {number} [params.precision=2] decimal places of the amounts (general settings); the totals add up the raw
 *   amounts and are rounded at the end
 * @returns {{entries: Array<Object>, totals: Object, balancing: Object, profit: number}}
 */
const buildTrialBalance = ({
  accounts,
  openingById,
  periodById,
  priorYearById,
  accountIds,
  precision = DEFAULT_PRECISION,
}) => {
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
  const openings = openingNets(sorted, openingById, priorYearById);
  const own = (account) => ({
    [COLUMN.OPENING]: openings.get(key(account)),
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

/**
 * The report of §4.1: one row per account (heads are left out, their sub accounts are the rows) in groups per
 * category (a head account only when it carries postings of its own), opening and closing balance written on one side, the movement as posted on both sides.
 * @param {Object} params same as `buildTrialBalance`, plus
 * @param {Map<string, number>} [params.linesById] journal lines of the period per account
 * @param {boolean} [params.allAccounts=false] every account, also those without any amount
 * @returns {{groups: Array<Object>, totals: Object, selisih: Object}}
 */
const buildStatement = ({
  accounts,
  openingById,
  periodById,
  priorYearById,
  linesById = new Map(),
  accountIds,
  allAccounts = false,
  precision = DEFAULT_PRECISION,
}) => {
  const round = (value) => roundMoney(value, precision);
  const openings = openingNets(accounts, openingById, priorYearById);
  const { childrenOf } = buildAccountTree(accounts);
  let wanted = null;
  if (accountIds && accountIds.length > 0) {
    wanted = new Set(accountIds.flatMap((id) => [String(id), ...getDescendantIds(id, childrenOf)]));
  }
  const compareNumber = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

  const rows = accounts
    // a head only groups its sub accounts; one that carries postings of its own stays, or the totals would lose them
    .filter((account) => {
      const id = String(account._id);
      const posted = openings.get(id) !== 0 || net(periodById.get(id)) !== 0 || (periodById.get(id) || ZERO).debit !== 0;
      return (!isHeadAccount(account) || posted) && (!wanted || wanted.has(id));
    })
    .sort((a, b) => compareNumber(a.accountNumber, b.accountNumber))
    .map((account) => {
      const id = String(account._id);
      const movement = periodById.get(id) || ZERO;
      const open = split(openings.get(id), round);
      const close = split(openings.get(id) + net(movement), round);
      return {
        id: String(account._id),
        code: account.accountNumber,
        name: account.name,
        category: (account.category && account.category.name) || UNCATEGORIZED,
        lines: linesById.get(id) || 0,
        open_debit: open.debit,
        open_credit: open.credit,
        debit: round(movement.debit || 0),
        credit: round(movement.credit || 0),
        close_debit: close.debit,
        close_credit: close.credit,
      };
    })
    .filter((row) => allAccounts || AMOUNTS.some((field) => row[field] !== 0));

  const sum = (list) => Object.fromEntries(AMOUNTS.map((f) => [f, round(list.reduce((t, r) => t + r[f], 0))]));
  // groups in the order of the chart of accounts: by the first account number of the category
  const order = [];
  rows.forEach((row) => {
    if (!order.includes(row.category)) order.push(row.category);
  });
  order.sort((a, b) => (a === UNCATEGORIZED) - (b === UNCATEGORIZED));
  const groups = order.map((label) => {
    const list = rows.filter((row) => row.category === label);
    return { key: label, label, rows: list, ...sum(list) };
  });
  const totals = sum(rows);
  const selisih = {
    open: round(totals.open_debit - totals.open_credit),
    move: round(totals.debit - totals.credit),
    close: round(totals.close_debit - totals.close_credit),
  };
  return { groups, totals, selisih };
};

module.exports = { COLUMN, COLUMNS, RETAINED_EARNINGS_NUMBER, buildTrialBalance, buildStatement };
