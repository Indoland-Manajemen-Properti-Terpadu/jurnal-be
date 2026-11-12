/**
 * Pure calculations of the budget reports (no database), so they can be unit tested. Both reports put the budget next
 * to the actual figures of the profit & loss: the same sections, accounts and totals (`profitLoss.calc`).
 */
const moment = require('moment');
const { getNormalBalance, NORMAL_BALANCE } = require('../account/account.hierarchy');
const { buildProfitLoss, buildRows, sectionOf, SECTION, ROW } = require('../profitLoss/profitLoss.calc');

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const MONTH_FORMAT = 'YYYY-MM';

// sections where more than budgeted is good news; for the other (cost) sections less is good news
const INCOME_SECTIONS = [SECTION.REVENUE, SECTION.OTHER_INCOME];
// fields of the profit & loss summary that are costs; every other field is income or profit
const COST_FIELDS = ['totalContra', 'totalDirectCost', 'totalOpex', 'totalOtherExpense', 'totalTaxes'];

/**
 * Months (`YYYY-MM`) touched by a period, oldest first.
 * @param {Date|string} start
 * @param {Date|string} end
 * @returns {string[]}
 */
const monthsOf = (start, end) => {
  const months = [];
  const last = moment(end).startOf('month');
  // an invalid date is never "after" anything, so the loop below would never end
  if (!moment(start).isValid() || !last.isValid()) return months;
  for (let m = moment(start).startOf('month'); !m.isAfter(last); m.add(1, 'month')) months.push(m.format(MONTH_FORMAT));
  return months;
};

// a budget covers at most one year of months
const MAX_BUDGET_MONTHS = 12;

/**
 * Months of a budget, `startMonth` to `endMonth`.
 * @param {{startMonth: string, endMonth: string}} budget
 * @returns {string[]}
 */
const budgetMonthsOf = ({ startMonth, endMonth }) =>
  monthsOf(moment(startMonth, MONTH_FORMAT, true), moment(endMonth, MONTH_FORMAT, true));

/**
 * The budget with `startMonth` and `endMonth` filled in: a budget saved before budgets had a range of months has a
 * calendar `year` (12 amounts per line), which is January to December of that year.
 * @param {Object} budget plain budget
 * @returns {Object}
 */
const withRange = (budget) =>
  budget.startMonth || !budget.year ? budget : { ...budget, startMonth: `${budget.year}-01`, endMonth: `${budget.year}-12` };

/**
 * Problem with the range of a budget or the number of amounts of its lines, or null when it is valid.
 * @param {{startMonth: string, endMonth: string, lines?: Array<{amounts: number[]}>}} budget
 * @returns {string|null}
 */
const budgetError = (budget) => {
  if (budget.endMonth < budget.startMonth) return 'Bulan akhir anggaran tidak boleh sebelum bulan mulai';
  const count = budgetMonthsOf(budget).length;
  if (count > MAX_BUDGET_MONTHS) return `Rentang anggaran maksimal ${MAX_BUDGET_MONTHS} bulan`;
  if ((budget.lines || []).some((line) => (line.amounts || []).length !== count)) {
    return `Setiap akun harus berisi ${count} nilai bulanan (${budget.startMonth} s/d ${budget.endMonth})`;
  }
  return null;
};

/**
 * Budget of the given months as debit / credit totals per account, so it goes through the same profit & loss
 * calculation as the postings. A budget amount sits on the normal side of its account.
 * @param {Object} params
 * @param {{startMonth: string, endMonth: string, lines: Array<{account: *, amounts: number[]}>}} params.budget
 * @param {string[]} params.months `YYYY-MM`; months outside the budget have no budget
 * @param {Map<string, Object>} params.accountsById account (with `category`, `isContra`) per id
 * @returns {Map<string, {debit: number, credit: number}>}
 */
const budgetTotals = ({ budget, months, accountsById }) => {
  const own = budgetMonthsOf(budget);
  const indexes = months.map((month) => own.indexOf(month)).filter((i) => i >= 0);
  const totals = new Map();
  (budget.lines || []).forEach((line) => {
    const id = String(line.account && line.account._id ? line.account._id : line.account);
    const account = accountsById.get(id);
    if (!account) return;
    const amount = indexes.reduce((sum, i) => sum + (Number((line.amounts || [])[i]) || 0), 0);
    const total = totals.get(id) || { debit: 0, credit: 0 };
    if (getNormalBalance(account) === NORMAL_BALANCE.CREDIT) total.credit += amount;
    else total.debit += amount;
    totals.set(id, total);
  });
  return totals;
};

/**
 * Add debit / credit totals per account (e.g. the months of a period).
 * @param {Array<Map<string, {debit: number, credit: number}>>} maps
 * @returns {Map<string, {debit: number, credit: number}>}
 */
const sumTotals = (maps) => {
  const out = new Map();
  maps.forEach((map) =>
    map.forEach(({ debit, credit }, id) => {
      const total = out.get(id) || { debit: 0, credit: 0 };
      out.set(id, { debit: total.debit + debit, credit: total.credit + credit });
    })
  );
  return out;
};

/**
 * Budget next to actual. `variance` = actual - budget; `percent` = actual as a percentage of the budget (null without a
 * budget); `favorable` = the variance is good news (more income, or less cost, than budgeted).
 * @param {number} budget
 * @param {number} actual
 * @param {boolean} isIncome
 */
const compare = (budget, actual, isIncome) => {
  const variance = round2(actual - budget);
  return {
    budget: round2(budget),
    actual: round2(actual),
    variance,
    percent: budget ? round2((actual / budget) * 100) : null,
    favorable: isIncome ? variance >= 0 : variance <= 0,
  };
};

const rowKey = (row) => `${row.type}:${row.account ? row.account.id : row.groupId || row.key || ''}`;

/**
 * Budget vs actual income statement: the rows of the profit & loss with a budget, actual, variance and percentage.
 * @param {Object} params
 * @param {Array<Object>} params.accounts profit & loss accounts (see `buildProfitLoss`)
 * @param {Map<string, Object>} params.headOf sub account id → head account
 * @param {Map<string, {debit: number, credit: number}>} params.actualById postings of the period per account
 * @param {Map<string, {debit: number, credit: number}>} params.budgetById budget of the period per account
 * @param {string} [params.lang] `id`, `en` or absent for the texts of the profit & loss sheet
 * @returns {{sections: Array<Object>, summary: Object, rows: Array<Object>}}
 */
const buildBudgetIncomeStatement = ({ accounts, headOf, actualById, budgetById, lang }) => {
  const actual = buildProfitLoss({ accounts, totalsById: actualById, headOf });
  const budget = buildProfitLoss({ accounts, totalsById: budgetById, headOf });
  // shortcut: rows follow the actual report; a legacy head account that carries postings only in the budget is not
  // listed (budgets should be on postable accounts), its budget still counts in the totals
  const budgetRows = new Map(buildRows({ ...budget, lang }).map((row) => [rowKey(row), row]));
  const sectionOfAccount = new Map(accounts.map((a) => [String(a._id), sectionOf(a)]));

  let current = null;
  const rows = buildRows({ ...actual, lang }).map((row) => {
    const { debit, credit, amount, ...rest } = row;
    if (row.type === ROW.ACCOUNT) current = sectionOfAccount.get(String(row.account.id));
    if (row.type === ROW.TOTAL || row.type === ROW.TITLE) current = row.key;
    if (amount === null) return { ...rest, budget: null, actual: null, variance: null, percent: null, favorable: null };
    const planned = budgetRows.get(rowKey(row));
    const isIncome = row.type === ROW.PROFIT || INCOME_SECTIONS.includes(current);
    return { ...rest, ...compare(planned ? planned.amount : 0, amount, isIncome) };
  });

  const sections = actual.sections.map((section, i) => ({
    key: section.key,
    ...compare(budget.sections[i].total, section.total, INCOME_SECTIONS.includes(section.key)),
  }));
  const summary = Object.fromEntries(
    Object.keys(actual.summary).map((field) => [
      field,
      compare(budget.summary[field], actual.summary[field], !COST_FIELDS.includes(field)),
    ])
  );
  return { sections, summary, rows };
};

/**
 * Income, cost and profit of one profit & loss result.
 * @param {Object} summary `summary` of `buildProfitLoss`
 */
const totalsOf = (summary) => ({
  income: summary.totalRevenue + summary.totalOtherIncome,
  expense: summary.totalDirectCost + summary.totalOpex + summary.totalOtherExpense + summary.totalTaxes,
  profit: summary.profitAfterTax,
});

const compareTotals = (budget, actual) => ({
  income: compare(budget.income, actual.income, true),
  expense: compare(budget.expense, actual.expense, false),
  profit: compare(budget.profit, actual.profit, true),
});

/**
 * Budget summary: income, cost and profit of the budget against the actual figures, for the whole period and per month.
 * @param {Object} params
 * @param {Array<Object>} params.accounts profit & loss accounts
 * @param {Map<string, Object>} params.headOf sub account id → head account
 * @param {Object} params.budget budget with `startMonth`, `endMonth` and `lines`
 * @param {string[]} params.months months of the period (`YYYY-MM`)
 * @param {Map<string, Map<string, {debit: number, credit: number}>>} params.actualByMonth postings per month, per account
 * @returns {{totals: Object, months: Array<Object>}}
 */
const buildBudgetSummary = ({ accounts, headOf, budget, months, actualByMonth }) => {
  const accountsById = new Map(accounts.map((a) => [String(a._id), a]));
  const totalsFor = (totalsById) => totalsOf(buildProfitLoss({ accounts, totalsById, headOf }).summary);

  const perMonth = months.map((month) => {
    const planned = totalsFor(budgetTotals({ budget, months: [month], accountsById }));
    const actual = totalsFor(actualByMonth.get(month) || new Map());
    return { month, ...compareTotals(planned, actual) };
  });

  const planned = totalsFor(budgetTotals({ budget, months, accountsById }));
  const actual = totalsFor(sumTotals(months.map((month) => actualByMonth.get(month) || new Map())));
  return { totals: compareTotals(planned, actual), months: perMonth };
};

/**
 * Budget management: the budget itself in the profit & loss layout, one column per month of the budget and a total
 * column. Every profit & loss account is listed, also the ones without a budget.
 * @param {Object} params
 * @param {Array<Object>} params.accounts profit & loss accounts
 * @param {Map<string, Object>} params.headOf sub account id → head account
 * @param {Object} params.budget budget with `startMonth`, `endMonth` and `lines`
 * @param {string} [params.lang] `id`, `en` or absent for the texts of the profit & loss sheet
 * @returns {{months: string[], sections: Array<Object>, summary: Object, rows: Array<Object>}}
 */
const buildBudgetManagement = ({ accounts, headOf, budget, lang }) => {
  const accountsById = new Map(accounts.map((a) => [String(a._id), a]));
  const months = budgetMonthsOf(budget);
  const reportOf = (period) =>
    buildProfitLoss({ accounts, totalsById: budgetTotals({ budget, months: period, accountsById }), headOf });
  // every month lists the same rows in the same order: the accounts do not change and a budget is never on a head
  // account, so the rows of a month line up with the rows of the whole budget by position
  const monthRows = months.map((month) => buildRows({ ...reportOf([month]), lang }));
  const whole = reportOf(months);
  const rows = buildRows({ ...whole, lang }).map((row, i) => {
    const { debit, credit, amount, ...rest } = row;
    return { ...rest, amounts: amount === null ? null : monthRows.map((r) => r[i].amount), total: amount };
  });
  return {
    months,
    sections: whole.sections.map(({ key, total }) => ({ key, total })),
    summary: whole.summary,
    rows,
  };
};

module.exports = {
  MONTH_FORMAT,
  MAX_BUDGET_MONTHS,
  monthsOf,
  budgetMonthsOf,
  withRange,
  budgetError,
  budgetTotals,
  sumTotals,
  compare,
  buildBudgetIncomeStatement,
  buildBudgetSummary,
  buildBudgetManagement,
};
