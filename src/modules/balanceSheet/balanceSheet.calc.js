/**
 * Pure builders of the balance sheet (no mongoose), so they can be unit tested.
 * Flow: `buildPeriodLines` turns the balances of one date into account lines, `buildBalanceSheet` merges the lines of
 * the report date with those of the comparison date and shapes the report.
 */
const moment = require('moment');
const { buildHeadOf, getAncestorIds, idOf } = require('../account/account.hierarchy');
const { roundMoney } = require('../../utils/money');

const HEAD_SECTIONS = ['assets', 'liabilities', 'equity'];

const ASSET_CATEGORY_IDS = ['KB', 'AR', 'PSD', 'ALL', 'AT', 'DA', 'ALN'];
const NON_CURRENT_ASSET_CATEGORY_IDS = ['AT', 'ALN'];
const DEPRECIATION_CATEGORY_IDS = ['DA'];
const LIABILITY_CATEGORY_IDS = ['AP', 'KLL', 'KJP'];
const LONG_TERM_LIABILITY_CATEGORY_IDS = ['KJP'];
const EQUITY_CATEGORY_IDS = ['EKU'];
const REVENUE_CATEGORY_IDS = ['PDP', 'PLN'];
const EXPENSE_CATEGORY_IDS = ['HPP', 'BOP', 'BLN'];
const BANK_CATEGORY_ID = 'KB';
const MAPPED_CATEGORY_IDS = new Set([
  ...ASSET_CATEGORY_IDS,
  ...LIABILITY_CATEGORY_IDS,
  ...EQUITY_CATEGORY_IDS,
  ...REVENUE_CATEGORY_IDS,
  ...EXPENSE_CATEGORY_IDS,
]);
const OVERDRAFT_CATEGORY_NAME = 'Cerukan Bank';
const NET_PROFIT = { categoryId: 'EKU', categoryName: 'Ekuitas', accountName: 'Laba Tahun Berjalan' };
const EARLIER_PROFIT_NAME = 'Laba Periode Lalu (belum ditutup)';

/** Blocks of the balance sheet, in the order they are shown. */
const GROUP = {
  CURRENT_ASSETS: 'currentAssets',
  NON_CURRENT_ASSETS: 'nonCurrentAssets',
  DEPRECIATION: 'depreciationAmortization',
  CURRENT_LIABILITIES: 'currentLiabilities',
  LONG_TERM_LIABILITIES: 'longTermLiabilities',
  EQUITY: 'equity',
};
const GROUP_ORDER = Object.values(GROUP);
const GROUP_SECTION = {
  [GROUP.CURRENT_ASSETS]: 'assets',
  [GROUP.NON_CURRENT_ASSETS]: 'assets',
  [GROUP.DEPRECIATION]: 'assets',
  [GROUP.CURRENT_LIABILITIES]: 'liabilities',
  [GROUP.LONG_TERM_LIABILITIES]: 'liabilities',
  [GROUP.EQUITY]: 'equity',
};

const normalizeCategoryId = (value) => (value ? `${value}`.trim().toUpperCase() : null);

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
 * Lines that carry a `compareBalance` add up a `compareBalance` too.
 * @param {Array<{section: string, balance: number, compareBalance?: number, headPath: Array<Object>}>} items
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
        if (item.compareBalance !== undefined) total.compareBalance = (total.compareBalance || 0) + item.compareBalance;
        totals.set(key, total);
      });
    });
  return [...totals.values()].sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)));
};

/** @returns {'assets'|'liabilities'|'equity'|'revenue'|'expense'} section of an account by its category */
const sectionOf = (category) => {
  const id = normalizeCategoryId(category && category.categoryID);
  if (ASSET_CATEGORY_IDS.includes(id)) return 'assets';
  if (LIABILITY_CATEGORY_IDS.includes(id)) return 'liabilities';
  if (EQUITY_CATEGORY_IDS.includes(id)) return 'equity';
  if (REVENUE_CATEGORY_IDS.includes(id)) return 'revenue';
  if (EXPENSE_CATEGORY_IDS.includes(id)) return 'expense';
  return category && category.isDebit === true ? 'assets' : 'liabilities';
};

/** Assets and expenses grow with debit, the rest with credit. */
const balanceOf = (section, debit = 0, credit = 0) =>
  section === 'assets' || section === 'expense' ? debit - credit : credit - debit;

const groupOf = (section, categoryId) => {
  if (section === 'equity') return GROUP.EQUITY;
  if (section === 'liabilities') {
    return LONG_TERM_LIABILITY_CATEGORY_IDS.includes(categoryId) ? GROUP.LONG_TERM_LIABILITIES : GROUP.CURRENT_LIABILITIES;
  }
  if (NON_CURRENT_ASSET_CATEGORY_IDS.includes(categoryId)) return GROUP.NON_CURRENT_ASSETS;
  if (DEPRECIATION_CATEGORY_IDS.includes(categoryId)) return GROUP.DEPRECIATION;
  return GROUP.CURRENT_ASSETS;
};

/** Direct head of a line (the last of its head path), null when it sits at the top level. */
const headFields = (headPath) => {
  const head = headPath[headPath.length - 1];
  return {
    headAccountId: head ? head.accountId : null,
    headAccountNumber: head ? head.accountNumber : null,
    headAccountName: head ? head.accountName : null,
  };
};

/**
 * Account lines of one date.
 * A bank account with a negative balance is shown as `Cerukan Bank` under the short term liabilities (positive amount).
 * Revenue and expense accounts are not lines: their result is the net profit of the year.
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts of the site: `_id`, `accountNumber`, `name`, `category` (id), `subAccount`, `isArchived`
 * @param {Map<string, Object>} params.categoriesById category by id: `categoryID`, `name`, `isDebit`
 * @param {Map<string, {debit: number, credit: number}>} params.totalsById posted debit and credit per account id
 * @param {Function} params.headPathOf from `headPathResolver`
 * @param {boolean} [params.includeAll] also list the accounts that can be posted but have no journal yet (balance 0)
 * @returns {{lines: Array<Object>, netProfit: number}}
 */
const buildPeriodLines = ({
  asOf,
  accounts,
  categoriesById,
  totalsById,
  headPathOf,
  nonprofit = false,
  includeAll = false,
}) => {
  const lines = [];
  let revenue = 0;
  let expense = 0;
  let restricted = 0;
  let yearClosingNet = 0;

  accounts.forEach((account) => {
    const id = String(account._id);
    const totals = totalsById.get(id);
    const postable = !account.subAccount || account.subAccount.length === 0;
    if (!totals && !(includeAll && postable && !account.isArchived)) return;

    const category = categoriesById.get(String(account.category)) || null;
    const section = sectionOf(category);
    const balance = balanceOf(section, totals ? totals.debit : 0, totals ? totals.credit : 0);
    if (totals && (section === 'revenue' || section === 'expense')) yearClosingNet += totals.yearClosingNet || 0;
    if (nonprofit && totals) {
      if (section === 'revenue' || section === 'expense') {
        restricted += (account.accountNumber === '4-20012' ? totals.nonClosingNet : totals.restrictedNet) || 0;
      } else if (section === 'equity' && account.accountNumber === '3-10001') {
        restricted += balance;
      }
    }
    if (section === 'revenue') {
      revenue += balance;
      return;
    }
    if (section === 'expense') {
      expense += balance;
      return;
    }

    const categoryId = normalizeCategoryId(category && category.categoryID);
    const base = {
      accountId: account._id,
      accountNumber: account.accountNumber,
      accountName: account.name,
      categoryId,
      categoryName: (category && category.name) || null,
      unmapped: !MAPPED_CATEGORY_IDS.has(categoryId),
      section,
      balance,
      reclassified: false,
      headPath: headPathOf(account._id),
      ...headFields(headPathOf(account._id)),
    };
    if (categoryId === BANK_CATEGORY_ID && account.isBankAccount === true && balance < 0) {
      lines.push({
        ...base,
        section: 'liabilities',
        group: GROUP.CURRENT_LIABILITIES,
        categoryName: OVERDRAFT_CATEGORY_NAME,
        balance: -balance,
        reclassified: true,
        headPath: [],
        ...headFields([]),
      });
      return;
    }
    let group = groupOf(section, categoryId);
    if (asOf && account.depositMaturityDate && !base.unmapped) {
      const longTerm = moment(account.depositMaturityDate).isAfter(moment(asOf).add(1, 'year'), 'day');
      if (section === 'assets') group = longTerm ? GROUP.NON_CURRENT_ASSETS : GROUP.CURRENT_ASSETS;
      if (section === 'liabilities') group = longTerm ? GROUP.LONG_TERM_LIABILITIES : GROUP.CURRENT_LIABILITIES;
    }
    lines.push({ ...base, group });
  });

  return { lines, netProfit: revenue - expense, nonprofit, restricted, yearClosingNet };
};

const lineKey = (line) => `${line.group}:${line.accountId === null ? line.accountName : String(line.accountId)}`;

/** Net profit of the year as the last line of the equity. */
const netProfitLine = (balance, accountName = NET_PROFIT.accountName) => ({
  accountId: null,
  accountNumber: null,
  accountName,
  categoryId: NET_PROFIT.categoryId,
  categoryName: NET_PROFIT.categoryName,
  section: 'equity',
  group: GROUP.EQUITY,
  balance,
  derived: accountName === NET_PROFIT.accountName,
  reclassified: false,
  headPath: [],
  ...headFields([]),
});

/** Separate this year's profit from earlier periods that have not been closed. */
const profitLines = (period, precision) => {
  const currentYear = period.currentYearProfit === undefined ? period.netProfit : period.currentYearProfit;
  const outstanding = currentYear + (period.yearClosingNet || 0);
  const earlier = period.netProfit - outstanding;
  const lines = [netProfitLine(outstanding)];
  if (roundMoney(earlier, precision) !== 0) lines.push(netProfitLine(earlier, EARLIER_PROFIT_NAME));
  return lines;
};

/**
 * Lines of the report date with the balance of the same line on the comparison date (0 when it has none there, and
 * lines that only exist on the comparison date come with balance 0).
 * @returns {Array<Object>} lines with `balance` and `compareBalance`
 */
const statementLines = (period, precision) => {
  if (!period.nonprofit) return [...period.lines, ...profitLines(period, precision)];
  const equity = period.lines.filter((line) => !line.unmapped && line.section === 'equity');
  const total = roundMoney(
    equity.reduce((sum, line) => sum + line.balance, period.netProfit),
    precision
  );
  const restricted = roundMoney(period.restricted, precision);
  return [
    ...period.lines.filter((line) => line.unmapped || line.section !== 'equity'),
    ...[
      [total - restricted, 'Aset neto tanpa pembatasan'],
      [restricted, 'Aset neto dengan pembatasan'],
    ].map(([balance, label]) => ({ ...netProfitLine(balance, label), categoryId: label, categoryName: label })),
  ];
};

const mergePeriods = (current, compare, precision) => {
  const withNet = (period) => statementLines(period, precision);
  const compareByKey = new Map(withNet(compare).map((line) => [lineKey(line), line]));
  const seen = new Set();
  const merged = withNet(current).map((line) => {
    const key = lineKey(line);
    seen.add(key);
    const other = compareByKey.get(key);
    return { ...line, compareBalance: other ? other.balance : 0 };
  });
  compareByKey.forEach((line, key) => {
    if (!seen.has(key)) merged.push({ ...line, balance: 0, compareBalance: line.balance });
  });
  return merged;
};

const byAccountNumber = (a, b) => {
  if (a.accountId === null && b.accountId === null) return 0;
  if (a.accountId === null) return 1;
  if (b.accountId === null) return -1;
  return String(a.accountNumber).localeCompare(String(b.accountNumber));
};

/**
 * Amounts of a line or total at the precision of the site; with a comparison also the change and its percentage.
 * `changePercent` is relative to the comparison balance (null when that is 0).
 * @param {Object} item has `balance` and, with a comparison, `compareBalance`, all raw
 * @param {number} precision
 * @param {boolean} hasCompare
 */
const withAmounts = (item, precision, hasCompare) => {
  const round = (value) => roundMoney(value, precision);
  if (!hasCompare) return { ...item, balance: round(item.balance) };
  const { balance, compareBalance } = item;
  const change = balance - compareBalance;
  return {
    ...item,
    balance: round(balance),
    compareBalance: round(compareBalance),
    change: round(change),
    changePercent: compareBalance === 0 ? null : roundMoney((change / Math.abs(compareBalance)) * 100, 2),
  };
};

const isZero = (item, precision) =>
  roundMoney(item.balance, precision) === 0 && roundMoney(item.compareBalance || 0, precision) === 0;

const sumOf = (items, key) => items.reduce((sum, item) => sum + (item[key] || 0), 0);

/** Category subtotals (account lines grouped by group and category), in the order of the first account number. */
const buildCategories = (lines) => {
  const map = new Map();
  lines.forEach((line) => {
    const key = `${line.group}:${line.categoryId}:${line.reclassified ? 'overdraft' : ''}`;
    const total = map.get(key) || {
      group: line.group,
      categoryId: line.categoryId,
      categoryName: line.categoryName,
      reclassified: line.reclassified,
      balance: 0,
      compareBalance: 0,
      firstNumber: line.accountNumber === null ? '￿' : String(line.accountNumber),
    };
    total.balance += line.balance;
    total.compareBalance += line.compareBalance || 0;
    if (line.accountNumber !== null && String(line.accountNumber) < total.firstNumber)
      total.firstNumber = String(line.accountNumber);
    map.set(key, total);
  });
  return [...map.values()].sort(
    (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.firstNumber.localeCompare(b.firstNumber)
  );
};

/**
 * The balance sheet.
 * @param {Object} params
 * @param {{lines: Array<Object>, netProfit: number}} params.current lines of the report date
 * @param {{lines: Array<Object>, netProfit: number}|null} [params.compare] lines of the comparison date, null = no comparison
 * @param {number} params.precision decimals of the site
 * @param {boolean} [params.showZero] list the accounts (and categories) whose balance is 0
 * @param {boolean} [params.summary] only the categories, no account lines and no head subtotals
 * @returns {Object} lines carry `balance` and, with a comparison, `compareBalance`, `change`, `changePercent`
 */
const buildBalanceSheet = ({ current, compare = null, precision, showZero = false, summary = false }) => {
  const hasCompare = Boolean(compare);
  const allLines = hasCompare
    ? mergePeriods(current, compare, precision)
    : statementLines(current, precision).map((line) => ({ ...line }));
  const merged = allLines.filter((line) => !line.unmapped).sort(byAccountNumber);

  // totals add up the raw balances; every amount is rounded to the precision of the site only when it is shown
  const groupTotal = (...groups) => {
    const items = merged.filter((line) => groups.includes(line.group));
    return { balance: sumOf(items, 'balance'), compareBalance: sumOf(items, 'compareBalance') };
  };
  const rawTotals = {
    currentAssets: groupTotal(GROUP.CURRENT_ASSETS),
    nonCurrentAssets: groupTotal(GROUP.NON_CURRENT_ASSETS),
    depreciationAmortization: groupTotal(GROUP.DEPRECIATION),
    assets: groupTotal(GROUP.CURRENT_ASSETS, GROUP.NON_CURRENT_ASSETS, GROUP.DEPRECIATION),
    currentLiabilities: groupTotal(GROUP.CURRENT_LIABILITIES),
    longTermLiabilities: groupTotal(GROUP.LONG_TERM_LIABILITIES),
    liabilities: groupTotal(GROUP.CURRENT_LIABILITIES, GROUP.LONG_TERM_LIABILITIES),
    equity: groupTotal(GROUP.EQUITY),
    liabilitiesAndEquity: groupTotal(GROUP.CURRENT_LIABILITIES, GROUP.LONG_TERM_LIABILITIES, GROUP.EQUITY),
  };
  const stripCompare = (items) => (hasCompare ? items : items.map(({ compareBalance, ...rest }) => rest));
  const totals = Object.fromEntries(
    Object.entries(rawTotals).map(([key, value]) => [key, stripCompare([withAmounts(value, precision, hasCompare)])[0]])
  );

  const headTotals = accumulateHeadTotals(merged.map((line) => ({ ...line, section: GROUP_SECTION[line.group] })));
  const categories = buildCategories(merged)
    .filter((category) => showZero || !isZero(category, precision))
    .map(({ firstNumber, ...category }) => withAmounts(category, precision, hasCompare));

  const visible = merged.filter((line) => line.accountId === null || showZero || !isZero(line, precision));
  const shown = (groups) =>
    summary
      ? []
      : visible.filter((line) => groups.includes(line.group)).map((line) => withAmounts(line, precision, hasCompare));
  const visibleHeads = summary ? [] : headTotals.filter((head) => showZero || !isZero(head, precision));
  const overdrafts = merged
    .filter((line) => line.reclassified && roundMoney(line.balance, precision) > 0)
    .map(({ accountNumber, accountName, balance }) => ({
      accountNumber,
      accountName,
      balance: roundMoney(balance, precision),
    }));
  const warnings = [current, ...(compare ? [compare] : [])].flatMap((period, index) =>
    period.lines.flatMap((line) => {
      const balance = roundMoney(line.balance, precision);
      if (!balance) return [];
      let status;
      if (line.unmapped) status = 'Periksa akun';
      else if (line.reclassified) status = OVERDRAFT_CATEGORY_NAME;
      else if (line.categoryId === BANK_CATEGORY_ID && balance < 0) status = 'Saldo kas negatif';
      else return [];
      return [
        {
          accountNumber: line.accountNumber,
          accountName: line.accountName,
          date: period.date,
          period: index === 0 ? 'current' : 'comparison',
          balance,
          status,
        },
      ];
    })
  );
  const unmapped = warnings.filter((item) => item.status === 'Periksa akun');
  const cashWarnings = warnings.filter((item) => item.status === 'Saldo kas negatif');

  return {
    entityMode: current.nonprofit ? 'nonprofit' : 'commercial',
    title: current.nonprofit ? 'Laporan Posisi Keuangan' : 'Neraca',
    warnings,
    cashWarnings,
    assets: {
      currentAssets: stripCompare(shown([GROUP.CURRENT_ASSETS])),
      nonCurrentAssets: stripCompare(shown([GROUP.NON_CURRENT_ASSETS])),
      depreciationAmortization: stripCompare(shown([GROUP.DEPRECIATION])),
      totalCurrentAssets: totals.currentAssets.balance,
      totalNonCurrentAssets: totals.nonCurrentAssets.balance,
      totalDepreciationAmortization: totals.depreciationAmortization.balance,
    },
    liabilities: stripCompare(shown([GROUP.CURRENT_LIABILITIES, GROUP.LONG_TERM_LIABILITIES]).sort(byAccountNumber)),
    equity: stripCompare(shown([GROUP.EQUITY])),
    headAccounts: stripCompare(visibleHeads.map((head) => withAmounts(head, precision, hasCompare))),
    categories: stripCompare(categories),
    overdrafts,
    unmapped,
    totalAssets: totals.assets.balance,
    totalLiabilities: totals.liabilities.balance,
    totalEquity: totals.equity.balance,
    totalLiabilitiesAndEquity: totals.liabilitiesAndEquity.balance,
    totals,
  };
};

module.exports = {
  GROUP,
  GROUP_ORDER,
  GROUP_SECTION,
  OVERDRAFT_CATEGORY_NAME,
  headPathResolver,
  accumulateHeadTotals,
  sectionOf,
  balanceOf,
  groupOf,
  buildPeriodLines,
  mergePeriods,
  buildBalanceSheet,
  withAmounts,
};
