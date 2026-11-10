/**
 * Pure calculations of the profit & loss report (no database), so they can be unit tested.
 * Layout follows the "PROFIT LOSS" sheet of the PRO-GL report.
 */
const moment = require('moment');
const { isHeadAccount, getNormalBalance } = require('../account/account.hierarchy');

const SECTION = {
  REVENUE: 'revenue',
  DIRECT_COST: 'directCost',
  OPEX: 'opex',
  OTHER_INCOME: 'otherIncome',
  OTHER_EXPENSE: 'otherExpense',
  TAX: 'tax',
};

// order = order of the report
const SECTIONS = [
  { key: SECTION.REVENUE, title: 'Pendapatan', categoryId: 'PDP' },
  { key: SECTION.DIRECT_COST, title: 'Beban Langsung', categoryId: 'HPP' },
  { key: SECTION.OPEX, title: 'Beban Operasional', categoryId: 'BOP' },
  { key: SECTION.OTHER_INCOME, title: 'Pendapatan Lain-lain', categoryId: 'PLN' },
  { key: SECTION.OTHER_EXPENSE, title: 'Beban Lain-lain', categoryId: 'BLN' },
  { key: SECTION.TAX, title: 'Pajak', categoryId: 'BLN' },
];

const P_AND_L_CATEGORY_IDS = [...new Set(SECTIONS.map((s) => s.categoryId))];

// Tax expenses share category BLN with other expenses; the chart of accounts numbers them 8-2xxxx.
const TAX_ACCOUNT_PREFIX = '8-2';

const normalize = (value) => (value ? `${value}`.trim().toUpperCase() : '');

/**
 * @param {Object} account account with `accountNumber` and `category.categoryID`
 * @returns {string|null} section key, null when the account is not part of the profit & loss
 */
const sectionOf = (account) => {
  const categoryId = normalize(account.category && account.category.categoryID);
  if (categoryId === 'BLN') {
    return `${account.accountNumber || ''}`.startsWith(TAX_ACCOUNT_PREFIX) ? SECTION.TAX : SECTION.OTHER_EXPENSE;
  }
  const found = SECTIONS.find((s) => s.categoryId === categoryId);
  return found ? found.key : null;
};

// Signed on the side of the category (revenue = credit - debit, expense = debit - credit), contra accounts are not
// flipped: a discount or return must reduce its section instead of adding to it.
const signedBalance = (debit, credit, account) =>
  account.category && account.category.isDebit === false ? credit - debit : debit - credit;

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

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts with `_id`, `accountNumber`, `name`, `category`, `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>} params.totalsById period postings per account id
 * @param {Map<string, Object>} params.headOf sub account id → head account
 * @returns {{sections: Array<Object>, summary: Object}}
 */
const buildProfitLoss = ({ accounts, totalsById, headOf }) => {
  const bySection = new Map(SECTIONS.map((s) => [s.key, []]));

  accounts.forEach((account) => {
    const key = sectionOf(account);
    if (!key) return;
    const own = totalsById.get(String(account._id)) || { debit: 0, credit: 0 };
    // a head only groups its sub accounts; a legacy head that still carries postings is kept so nothing is dropped
    if (isHeadAccount(account) && !own.debit && !own.credit) return;
    const head = headOf.get(String(account._id));
    bySection.get(key).push({
      account: accountInfo(account),
      accountNumber: account.accountNumber,
      balance: round2(signedBalance(own.debit, own.credit, account)),
      // the head takes the category of its sub accounts
      headAccount: head ? accountInfo({ ...head, category: account.category, isContra: false, subAccount: [1] }) : null,
    });
  });

  const sections = SECTIONS.map(({ key, title }) => {
    const items = bySection
      .get(key)
      .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber), undefined, { numeric: true }));
    return { key, title, accounts: items, total: round2(items.reduce((sum, item) => sum + item.balance, 0)) };
  });

  const total = (key) => sections.find((s) => s.key === key).total;
  const grossProfit = round2(total(SECTION.REVENUE) - total(SECTION.DIRECT_COST));
  const profitAfterOpex = round2(grossProfit - total(SECTION.OPEX));
  const profitNett = round2(profitAfterOpex + total(SECTION.OTHER_INCOME) - total(SECTION.OTHER_EXPENSE));
  const summary = {
    totalRevenue: total(SECTION.REVENUE),
    totalDirectCost: total(SECTION.DIRECT_COST),
    grossProfit,
    totalOpex: total(SECTION.OPEX),
    profitAfterOpex,
    totalOtherIncome: total(SECTION.OTHER_INCOME),
    totalOtherExpense: total(SECTION.OTHER_EXPENSE),
    profitNett,
    totalTaxes: total(SECTION.TAX),
    profitAfterTax: round2(profitNett - total(SECTION.TAX)),
  };

  return { sections, summary };
};

const PERIOD = {
  THIS_MONTH: 'this_month',
  LAST_MONTH: 'last_month',
  THIS_QUARTER: 'this_quarter',
  THIS_YEAR: 'this_year',
  CUSTOM: 'custom',
};

/**
 * Dates of a period filter (This Month, Last Month, This Quarter, This Year, Custom).
 * @param {string} period one of PERIOD
 * @param {Object} [options]
 * @param {Date|string} [options.startDate] used by `custom`
 * @param {Date|string} [options.endDate] used by `custom`
 * @param {Date} [options.now]
 * @returns {{startDate: Date, endDate: Date}}
 */
const resolvePeriod = (period, { startDate, endDate, now = new Date() } = {}) => {
  const range = (unit, offset = 0) => {
    const base = moment(now).add(offset, unit);
    return { startDate: base.clone().startOf(unit).toDate(), endDate: base.clone().endOf(unit).toDate() };
  };
  switch (period) {
    case PERIOD.THIS_MONTH:
      return range('month');
    case PERIOD.LAST_MONTH:
      return range('month', -1);
    case PERIOD.THIS_QUARTER:
      return range('quarter');
    case PERIOD.THIS_YEAR:
      return range('year');
    default:
      return { startDate: moment(startDate).startOf('day').toDate(), endDate: moment(endDate).endOf('day').toDate() };
  }
};

const ROW = {
  HEAD: 'head',
  ACCOUNT: 'account',
  SUBTOTAL: 'subtotal',
  TITLE: 'title',
  TOTAL: 'total',
  PROFIT: 'profit',
  BLANK: 'blank',
};

// label of the total row of a section and the profit row that follows it, as in the PRO-GL sheet
const TOTAL_LABEL = {
  [SECTION.REVENUE]: 'TOTAL PENDAPATAN',
  [SECTION.DIRECT_COST]: 'TOTAL BEBAN LANGSUNG',
  [SECTION.OPEX]: 'TOTAL BEBAN OPERASIONAL',
  [SECTION.OTHER_INCOME]: 'TOTAL OTHER INCOME',
  [SECTION.OTHER_EXPENSE]: 'TOTAL OTHER EXPENSES',
  [SECTION.TAX]: 'TOTAL TAXES',
};
// the column (debit / credit) where a positive amount of a section is shown; a negative amount goes to the other one
const SECTION_SIDE = {
  [SECTION.REVENUE]: 'credit',
  [SECTION.DIRECT_COST]: 'debit',
  [SECTION.OPEX]: 'debit',
  [SECTION.OTHER_INCOME]: 'credit',
  [SECTION.OTHER_EXPENSE]: 'debit',
  [SECTION.TAX]: 'debit',
};
const PROFIT_AFTER = {
  [SECTION.DIRECT_COST]: ['PROFIT/ LOSS GROSS', 'grossProfit'],
  [SECTION.OPEX]: ['PROFIT/LOSS AFTER OPEX', 'profitAfterOpex'],
  [SECTION.OTHER_EXPENSE]: ['PROFIT/ LOSS NETT', 'profitNett'],
  [SECTION.TAX]: ['PROFIT/LOSS AFTER TAX', 'profitAfterTax'],
};

/**
 * The report as the flat list of rows of the PRO-GL "PROFIT LOSS" sheet: a head account, its sub accounts and a
 * SUB TOTAL, accounts without a head on their own, then the totals and profit lines. Used by the exports.
 * @param {{sections: Array<Object>, summary: Object}} report result of `buildProfitLoss`
 * @returns {Array<{type: string, account: Object|null, label: string, amount: number|null, debit: number|null, credit: number|null}>}
 */
const buildRows = ({ sections, summary }) => {
  const rows = [];
  const push = (type, account, label, amount = null, side = null) => {
    if (amount === null) {
      rows.push({ type, account, label, amount, debit: null, credit: null });
      return;
    }
    // a positive amount goes to the column of the section, a negative one to the other column
    const natural = Math.max(amount, 0);
    const opposite = Math.max(-amount, 0);
    const isDebitSide = side === 'debit';
    rows.push({
      type,
      account,
      label,
      amount,
      debit: isDebitSide ? natural : opposite,
      credit: isDebitSide ? opposite : natural,
    });
  };

  sections.forEach((section) => {
    if (section.key === SECTION.TAX) push(ROW.TITLE, null, 'TAXES');
    const groups = new Map();
    const units = [];
    section.accounts.forEach((item) => {
      if (!item.headAccount) {
        units.push({ number: item.accountNumber, items: [item] });
        return;
      }
      const key = String(item.headAccount.id);
      if (!groups.has(key)) {
        const group = { number: item.headAccount.accountNumber, head: item.headAccount, items: [] };
        groups.set(key, group);
        units.push(group);
      }
      groups.get(key).items.push(item);
    });
    units
      .sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }))
      .forEach((unit) => {
        if (unit.head) push(ROW.HEAD, unit.head, unit.head.name);
        unit.items.forEach((item) =>
          push(ROW.ACCOUNT, item.account, item.account.name, item.balance, SECTION_SIDE[section.key])
        );
        if (unit.head)
          push(
            ROW.SUBTOTAL,
            null,
            'SUB TOTAL',
            round2(unit.items.reduce((sum, item) => sum + item.balance, 0)),
            SECTION_SIDE[section.key]
          );
      });
    push(ROW.TOTAL, null, TOTAL_LABEL[section.key], section.total, SECTION_SIDE[section.key]);
    if (PROFIT_AFTER[section.key]) {
      const [label, field] = PROFIT_AFTER[section.key];
      push(ROW.PROFIT, null, label, summary[field], 'credit');
      push(ROW.BLANK, null, '');
    }
  });
  return rows;
};

/**
 * @param {Array} rows
 * @param {number} [page=1]
 * @param {number} [limit] omitted = everything on one page (exports)
 * @returns {{items: Array, pagination: {page: number, limit: number, totalRows: number, totalPages: number}}}
 */
const paginateRows = (rows, page = 1, limit = null) => {
  const totalRows = rows.length;
  if (!limit) return { items: rows, pagination: { page: 1, limit: totalRows, totalRows, totalPages: 1 } };
  return {
    items: rows.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalRows, totalPages: Math.max(1, Math.ceil(totalRows / limit)) },
  };
};

module.exports = {
  paginateRows,
  PERIOD,
  ROW,
  resolvePeriod,
  buildRows,
  SECTION,
  SECTIONS,
  P_AND_L_CATEGORY_IDS,
  TAX_ACCOUNT_PREFIX,
  sectionOf,
  buildProfitLoss,
};
