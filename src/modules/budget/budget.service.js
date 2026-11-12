const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const { Budget } = require('./budget.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const { labelsOf, P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const {
  MONTH_FORMAT,
  monthsOf,
  budgetMonthsOf,
  withRange,
  budgetError,
  budgetTotals,
  buildBudgetIncomeStatement,
  buildBudgetSummary,
  buildBudgetManagement,
} = require('./budget.calc');
const ApiError = require('../../utils/ApiError');
const { assertPostableAccounts } = require('../account/account.hierarchy');

/**
 * Budget of the site, or 404.
 * @param {string} site
 * @param {string} budgetId
 */
const getBudget = async (site, budgetId) => {
  const budget = await Budget.findOne({ _id: budgetId, site }).lean();
  if (!budget) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  return withRange(budget);
};

/**
 * Dates of the report: a period preset or custom dates; without a period the months of the budget.
 */
const periodOf = (budget, { period, startDate, endDate }) => {
  if (!period) {
    return {
      period: null,
      start: moment(budget.startMonth, MONTH_FORMAT).startOf('month').toDate(),
      end: moment(budget.endMonth, MONTH_FORMAT).endOf('month').toDate(),
    };
  }
  const range = resolvePeriod(period, { startDate, endDate });
  return { period, start: range.startDate, end: range.endDate };
};

/** Profit & loss accounts of the site with their category, and the head account of each sub account. */
const loadAccounts = async (siteId) => {
  const categories = await CategoryAccount.find({ categoryID: { $in: P_AND_L_CATEGORY_IDS } }, '_id')
    .setOptions({ autopopulate: false })
    .lean();
  const [accounts, allAccounts] = await Promise.all([
    Account.find({ site: siteId, deleted: false, category: { $in: categories.map((c) => c._id) } })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .lean(),
    Account.find({ site: siteId, deleted: false }, 'accountNumber name subAccount')
      .setOptions({ autopopulate: false })
      .lean(),
  ]);
  const headOf = new Map();
  allAccounts.forEach((head) => (head.subAccount || []).forEach((sub) => headOf.set(String(sub), head)));
  return { accounts, headOf };
};

/**
 * Postings of the period per account (and per month when `byMonth`), without the closing journals.
 * @returns {Promise<Array<{_id: {account: *, month?: string}, debit: number, credit: number}>>}
 */
const loadActuals = (siteId, accounts, start, end, byMonth) =>
  JournalTransactionDetail.aggregate([
    {
      $match: {
        site: siteId,
        deleted: false,
        account: { $in: accounts.map((a) => a._id) },
        transactionDate: { $gte: start, $lte: end },
        // the closing journal of a period zeroes the nominal accounts; the report is the one before closing
        transactionType: { $ne: 'CLOSING' },
      },
    },
    {
      $group: {
        _id: {
          account: '$account',
          // months in the server time zone, the one the period dates are resolved in
          ...(byMonth && {
            month: { $dateToString: { format: '%Y-%m', date: '$transactionDate', timezone: moment().format('Z') } },
          }),
        },
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);

const budgetInfo = ({ _id, name, startMonth, endMonth, status }) => ({ id: _id, name, startMonth, endMonth, status });

const header = (budget, { period, start, end }) => ({
  budget: budgetInfo(budget),
  period,
  startDate: moment(start).format('YYYY-MM-DD'),
  endDate: moment(end).format('YYYY-MM-DD'),
});

/**
 * Budget vs actual income statement: the profit & loss of the period with the budget of each account next to it.
 * @param {Object} params
 * @param {string} params.site
 * @param {string} params.budgetId
 * @param {string} [params.period] preset of `reportFilter`; omitted = the months of the budget
 * @param {Date|string} [params.startDate] required for `custom`
 * @param {Date|string} [params.endDate] required for `custom`
 * @param {string} [params.lang] `id` or `en`
 * @param {number} [params.page=1]
 * @param {number} [params.limit] rows per page; omitted = all rows (exports)
 * @returns {Promise<Object>}
 */
const getBudgetIncomeStatement = async ({ site, budgetId, period, startDate, endDate, lang, page = 1, limit = null }) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const budget = await getBudget(siteId, budgetId);
  const range = periodOf(budget, { period, startDate, endDate });
  const { accounts, headOf } = await loadAccounts(siteId);

  const actuals = await loadActuals(siteId, accounts, range.start, range.end, false);
  const actualById = new Map(actuals.map((r) => [String(r._id.account), { debit: r.debit, credit: r.credit }]));
  const accountsById = new Map(accounts.map((a) => [String(a._id), a]));
  const budgetById = budgetTotals({ budget, months: monthsOf(range.start, range.end), accountsById });

  const report = buildBudgetIncomeStatement({ accounts, headOf, actualById, budgetById, lang });
  // totals cover every row, only the rows are paged
  const { items, pagination } = paginateRows(report.rows, page, limit);
  return {
    ...header(budget, range),
    lang: lang || null,
    sections: report.sections.map((section) => ({ ...section, title: labelsOf(lang).sections[section.key] })),
    summary: report.summary,
    rows: items,
    pagination,
  };
};

/**
 * Budget summary: income, cost and profit of the budget against the actual figures, for the period and per month.
 * @param {Object} params same as `getBudgetIncomeStatement`, without `lang` and paging
 * @returns {Promise<Object>}
 */
const getBudgetSummary = async ({ site, budgetId, period, startDate, endDate }) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const budget = await getBudget(siteId, budgetId);
  const range = periodOf(budget, { period, startDate, endDate });
  const { accounts, headOf } = await loadAccounts(siteId);

  const actuals = await loadActuals(siteId, accounts, range.start, range.end, true);
  const actualByMonth = new Map();
  actuals.forEach((r) => {
    if (!actualByMonth.has(r._id.month)) actualByMonth.set(r._id.month, new Map());
    actualByMonth.get(r._id.month).set(String(r._id.account), { debit: r.debit, credit: r.credit });
  });

  const months = monthsOf(range.start, range.end);
  const summary = buildBudgetSummary({ accounts, headOf, budget, months, actualByMonth });
  return {
    ...header(budget, range),
    // the months of the period outside the budget have no budget
    budgetMonths: months.filter((m) => budgetMonthsOf(budget).includes(m)).length,
    ...summary,
  };
};

/**
 * Budget management: the budget in the profit & loss layout, one column per month of the budget and a total column.
 * Every profit & loss account of the site is listed, also the ones without a budget.
 * @param {Object} params
 * @param {string} params.site
 * @param {string} params.budgetId
 * @param {string} [params.lang] `id` or `en`
 * @param {number} [params.page=1]
 * @param {number} [params.limit] rows per page; omitted = all rows (exports)
 * @returns {Promise<Object>}
 */
const getBudgetManagement = async ({ site, budgetId, lang, page = 1, limit = null }) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const budget = await getBudget(siteId, budgetId);
  const { accounts, headOf } = await loadAccounts(siteId);
  const report = buildBudgetManagement({ accounts, headOf, budget, lang });
  // totals cover every row, only the rows are paged
  const { items, pagination } = paginateRows(report.rows, page, limit);
  return {
    ...header(budget, periodOf(budget, {})),
    lang: lang || null,
    months: report.months,
    sections: report.sections.map((section) => ({ ...section, title: labelsOf(lang).sections[section.key] })),
    summary: report.summary,
    rows: items,
    pagination,
  };
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Accounts of budget lines must be postable profit & loss accounts of the site: the reports only read those, and a
 * head account would count its sub accounts twice.
 */
const assertLineAccounts = async (siteId, lines) => {
  const ids = [...new Set(lines.map((line) => String(line.account)))];
  if (ids.length === 0) return;
  // checked even when ENFORCE_POSTABLE_ACCOUNTS is off: a budget on a head is always wrong
  await assertPostableAccounts(ids, { force: true });
  const categories = await CategoryAccount.find({ categoryID: { $in: P_AND_L_CATEGORY_IDS } }, '_id')
    .setOptions({ autopopulate: false })
    .lean();
  const found = await Account.countDocuments({
    _id: { $in: ids },
    site: siteId,
    deleted: false,
    category: { $in: categories.map((c) => c._id) },
  });
  if (found !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun anggaran harus akun laba rugi (pendapatan atau beban) milik site ini');
  }
};

const assertBudget = (budget) => {
  const problem = budgetError(budget);
  if (problem) throw new ApiError(httpStatus.BAD_REQUEST, problem);
};

/** A budget with its lines' accounts and the total per line and per budget. */
const toDetail = (budget, accounts = []) => {
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const lines = (budget.lines || []).map((line) => {
    const account = byId.get(String(line.account));
    return {
      account: account
        ? { id: account._id, accountNumber: account.accountNumber, name: account.name }
        : { id: line.account, accountNumber: null, name: null },
      amounts: line.amounts,
      total: round2(line.amounts.reduce((sum, n) => sum + n, 0)),
    };
  });
  const { _id, site, lines: ignored, deleted, deletedAt, __v, ...rest } = budget;
  return {
    id: _id,
    ...rest,
    months: budgetMonthsOf(budget),
    total: round2(lines.reduce((sum, line) => sum + line.total, 0)),
    lines,
  };
};

/**
 * Budgets of the site, latest start month first, without their lines.
 * @param {string} site
 * @param {{year?: number, status?: string, search?: string, page?: number, limit?: number}} query `year` = budgets
 *   with at least one month in that year
 */
const getBudgets = async (site, { year, status, search, page = 1, limit = 10 }) => {
  const filter = { site: new mongoose.Types.ObjectId(site) };
  if (year) Object.assign(filter, { startMonth: { $lte: `${year}-12` }, endMonth: { $gte: `${year}-01` } });
  if (status) filter.status = status;
  if (search) filter.name = { $regex: escapeRegex(String(search)), $options: 'i' };

  const [rows, total] = await Promise.all([
    Budget.aggregate([
      { $match: { ...filter, deleted: false } },
      { $sort: { startMonth: -1, createdAt: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          id: '$_id',
          name: 1,
          startMonth: 1,
          endMonth: 1,
          status: 1,
          notes: 1,
          createdAt: 1,
          updatedAt: 1,
          lineCount: { $size: '$lines' },
          total: { $sum: { $map: { input: '$lines', as: 'l', in: { $sum: '$$l.amounts' } } } },
        },
      },
    ]),
    Budget.countDocuments({ ...filter, deleted: false }),
  ]);
  return {
    data: rows.map((row) => ({ ...row, total: round2(row.total) })),
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

/**
 * One budget with its lines.
 * @param {string} site
 * @param {string} budgetId
 */
const getBudgetDetail = async (site, budgetId) => {
  const budget = await getBudget(new mongoose.Types.ObjectId(site), budgetId);
  const accounts = await Account.find({ _id: { $in: budget.lines.map((l) => l.account) } }, 'accountNumber name')
    .setOptions({ autopopulate: false })
    .lean();
  return toDetail(budget, accounts);
};

/**
 * @param {string} site
 * @param {{name: string, startMonth: string, endMonth: string, status?: string, notes?: string, lines?: Array}} data
 */
const createBudget = async (site, data) => {
  const siteId = new mongoose.Types.ObjectId(site);
  assertBudget(data);
  await assertLineAccounts(siteId, data.lines || []);
  const budget = await Budget.create({ ...data, notes: data.notes || null, site: siteId });
  return getBudgetDetail(site, budget._id);
};

/**
 * Change a budget. `lines`, when sent, replace every line of the budget.
 * @param {string} site
 * @param {string} budgetId
 * @param {Object} data
 */
const updateBudget = async (site, budgetId, data) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const budget = await Budget.findOne({ _id: budgetId, site: siteId });
  if (!budget) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  // the range and the lines are checked together: a new range needs lines with as many months
  const current = withRange(budget.toObject());
  const range = { startMonth: data.startMonth || current.startMonth, endMonth: data.endMonth || current.endMonth };
  assertBudget({ ...range, lines: data.lines || budget.lines });
  if (data.lines) await assertLineAccounts(siteId, data.lines);
  // a budget saved with a calendar `year` gets its range written on the first edit
  Object.assign(budget, range, data, data.notes !== undefined ? { notes: data.notes || null } : {});
  await budget.save();
  return getBudgetDetail(site, budget._id);
};

/** Archive (soft delete) a budget. */
const deleteBudget = async (site, budgetId) => {
  const budget = await Budget.findOne({ _id: budgetId, site: new mongoose.Types.ObjectId(site) });
  if (!budget) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  await budget.delete();
};

module.exports = {
  getBudgetIncomeStatement,
  getBudgetManagement,
  getBudgetSummary,
  getBudgets,
  getBudgetDetail,
  createBudget,
  updateBudget,
  deleteBudget,
};
