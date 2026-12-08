/**
 * Pure expense report per category and period (no database), so it can be unit tested. The report counts the expense
 * lines (before tax) of booked expenses; amounts are summed raw and rounded once at the end (`utils/money.js`).
 */
const { roundMoney } = require('../../utils/money');

const GROUP_BY = ['month', 'quarter', 'year'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** Key of the period a date falls in: `2026-03`, `2026-Q1` or `2026`. `date` is a moment. */
const periodKey = (date, groupBy) => {
  if (groupBy === 'year') return date.format('YYYY');
  if (groupBy === 'quarter') return `${date.format('YYYY')}-Q${date.quarter()}`;
  return date.format('YYYY-MM');
};

const periodLabel = (date, groupBy) => {
  if (groupBy === 'year') return date.format('YYYY');
  if (groupBy === 'quarter') return `Q${date.quarter()} ${date.format('YYYY')}`;
  return `${MONTHS[date.month()]} ${date.format('YYYY')}`;
};

/**
 * Every period from `start` to `end` (inclusive), also those without expenses, so the columns do not jump.
 * @param {moment.Moment} start
 * @param {moment.Moment} end
 * @param {'month'|'quarter'|'year'} groupBy
 * @returns {Array<{key: string, label: string}>}
 */
const listPeriods = (start, end, groupBy) => {
  const unit = groupBy === 'year' ? 'year' : groupBy;
  const cursor = start.clone().startOf(unit);
  const periods = [];
  while (!cursor.isAfter(end)) {
    periods.push({ key: periodKey(cursor, groupBy), label: periodLabel(cursor, groupBy) });
    cursor.add(1, unit);
  }
  return periods;
};

/** MongoDB expression of the period key of a date field, the same as `periodKey` (in the given time zone). */
const periodSql = (groupBy, field, timezone) => {
  const date = { date: field, timezone };
  if (groupBy === 'year') return { $toString: { $year: date } };
  if (groupBy === 'quarter') {
    const quarter = { $toString: { $toInt: { $ceil: { $divide: [{ $month: date }, 3] } } } };
    return { $concat: [{ $toString: { $year: date } }, '-Q', quarter] };
  }
  return { $dateToString: { format: '%Y-%m', ...date } };
};

const addTo = (target, key, amount) => {
  // eslint-disable-next-line no-param-reassign
  target[key] = (target[key] || 0) + amount;
};

const roundedAmounts = (raw, periods, precision) =>
  Object.fromEntries(periods.map(({ key }) => [key, roundMoney(raw[key] || 0, precision)]));

/**
 * @param {Object} params
 * @param {Array<{account: string, period: string, amount: number}>} params.rows - raw sum per account and period
 * @param {Map<string, {id: string, accountNumber: string, name: string, category: {id: string, categoryID: string, name: string}}>} params.accounts
 * @param {Array<{key: string, label: string}>} params.periods
 * @param {number} params.precision
 * @returns {{periods: Array, categories: Array, totals: {amounts: Object, total: number}}}
 */
const buildExpenseReport = ({ rows, accounts, periods, precision }) => {
  const categories = new Map();
  const grand = {};
  rows.forEach(({ account, period, amount }) => {
    const info = accounts.get(String(account));
    if (!info) return;
    const catKey = info.category.id;
    if (!categories.has(catKey)) {
      categories.set(catKey, { ...info.category, raw: {}, accounts: new Map() });
    }
    const category = categories.get(catKey);
    if (!category.accounts.has(info.id)) category.accounts.set(info.id, { ...info, raw: {} });
    addTo(category.accounts.get(info.id).raw, period, amount);
    addTo(category.raw, period, amount);
    addTo(grand, period, amount);
  });

  const totalOf = (raw) =>
    roundMoney(
      periods.reduce((acc, { key }) => acc + (raw[key] || 0), 0),
      precision
    );
  const result = [...categories.values()]
    .map((category) => ({
      id: category.id,
      categoryID: category.categoryID,
      name: category.name,
      amounts: roundedAmounts(category.raw, periods, precision),
      total: totalOf(category.raw),
      accounts: [...category.accounts.values()]
        .map((a) => ({
          id: a.id,
          accountNumber: a.accountNumber,
          name: a.name,
          amounts: roundedAmounts(a.raw, periods, precision),
          total: totalOf(a.raw),
        }))
        .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber), undefined, { numeric: true })),
    }))
    .sort((a, b) => String(a.categoryID).localeCompare(String(b.categoryID)));

  return {
    periods,
    categories: result,
    totals: { amounts: roundedAmounts(grand, periods, precision), total: totalOf(grand) },
  };
};

module.exports = { GROUP_BY, periodKey, periodSql, listPeriods, buildExpenseReport };
