const SCALE = 10000;
const REVENUE_CATEGORIES = new Set(['PDP', 'PLN']);
const PL_CATEGORIES = new Set(['PDP', 'PLN', 'HPP', 'BOP', 'BLN']);
const { computeBalance } = require('../account/account.hierarchy');

const toUnits = (value, precision) => {
  const raw = String(value);
  const parts = raw.split('.');
  if (parts.length > 2 || parts[0].length === 0 || ![...parts[0]].every((char) => char >= '0' && char <= '9')) return null;
  if (parts[0].length > 1 && parts[0][0] === '0') return null;
  const decimals = parts[1] || '';
  if (
    decimals.length > precision ||
    decimals.length > 4 ||
    (parts.length === 2 && decimals.length === 0) ||
    ![...decimals].every((char) => char >= '0' && char <= '9')
  )
    return null;
  const units = Number(parts[0]) * SCALE + Number(decimals.padEnd(4, '0'));
  return Number.isSafeInteger(units) ? units : null;
};

const fromUnits = (units) => units / SCALE;

const buildRows = (lines, accounts, totals, precision, roundMoney) =>
  lines.map((line) => {
    const account = accounts.get(String(line.account));
    const posting = totals.get(`${line.account}:${line.month}`) || { debit: 0, credit: 0 };
    const isRevenue = REVENUE_CATEGORIES.has(account.category.categoryID) !== Boolean(account.isContra);
    const actual = roundMoney(computeBalance(posting.debit, posting.credit, account), precision);
    const planned = fromUnits(line.amountUnits);
    const variance = roundMoney(isRevenue ? actual - planned : planned - actual, precision);
    let condition = 'ON_TRACK';
    if (line.unplanned && actual !== 0) condition = 'OUTSIDE_BUDGET';
    else if (isRevenue && actual < planned) condition = 'BELOW_TARGET';
    else if (!isRevenue && planned > 0 && actual > planned) condition = 'OVER_BUDGET';
    else if (!isRevenue && planned > 0 && actual >= planned * 0.9) condition = 'NEAR_LIMIT';
    return {
      account: String(line.account),
      accountNumber: account.accountNumber,
      accountName: account.name,
      categoryID: account.category.categoryID,
      month: line.month,
      planned,
      actual,
      variance,
      utilizationPercent: planned > 0 ? Math.round((actual / planned) * 100) : null,
      warning: !isRevenue && planned > 0 && actual >= planned * 0.9,
      unplanned: Boolean(line.unplanned),
      condition,
    };
  });

module.exports = { SCALE, PL_CATEGORIES, toUnits, fromUnits, buildRows };
