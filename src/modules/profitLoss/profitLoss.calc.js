/**
 * Pure calculations of the profit & loss report (no database), so they can be unit tested.
 * Layout follows the "PROFIT LOSS" sheet of the PRO-GL report.
 */
const { isHeadAccount, getNormalBalance } = require('../account/account.hierarchy');
const { PERIOD, resolvePeriod, paginateRows } = require('../../utils/reportFilter');
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');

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

/**
 * Income tax expense (PSAK 46): current and deferred corporate income tax share category BLN with the other expenses
 * but are shown in a section of their own, after the profit before income tax. Final income tax (8-20004 PPh 4 (2)) is
 * not an income tax under PSAK 46 and stays with the other expenses. The numbers differ per company, so the service
 * passes the configured list (env `INCOME_TAX_ACCOUNT_NUMBERS`).
 */
const INCOME_TAX_ACCOUNT_NUMBERS = ['8-20002', '8-20003'];

const normalize = (value) => (value ? `${value}`.trim().toUpperCase() : '');

/**
 * @param {Object} account account with `accountNumber` and `category.categoryID`
 * @param {string[]} [incomeTaxAccountNumbers] account numbers of the income tax expense section
 * @returns {string|null} section key, null when the account is not part of the profit & loss
 */
const sectionOf = (account, incomeTaxAccountNumbers = INCOME_TAX_ACCOUNT_NUMBERS) => {
  const categoryId = normalize(account.category && account.category.categoryID);
  if (categoryId === 'BLN') {
    const number = `${account.accountNumber || ''}`.trim();
    return incomeTaxAccountNumbers.includes(number) ? SECTION.TAX : SECTION.OTHER_EXPENSE;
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

/**
 * Amounts are raw (not rounded) so that totals and profits add up the raw balances; `buildRows` and the service round
 * them to the precision of the site.
 * @param {Object} params
 * @param {Array<Object>} params.accounts accounts with `_id`, `accountNumber`, `name`, `category`, `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>} params.totalsById period postings per account id
 * @param {Map<string, Object>} [params.headOf] sub account id → direct head account (one level)
 * @param {(id: string) => Array<Object>} [params.headPathOf] account id → every head account above it, top level first;
 *   takes precedence over `headOf` (nested hierarchy)
 * @param {string[]} [params.incomeTaxAccountNumbers] account numbers of the income tax expense section
 * @returns {{sections: Array<Object>, summary: Object}}
 */
const buildProfitLoss = ({
  accounts,
  totalsById,
  headOf = new Map(),
  headPathOf = null,
  incomeTaxAccountNumbers = INCOME_TAX_ACCOUNT_NUMBERS,
}) => {
  const pathOf = (id) => {
    if (headPathOf) return headPathOf(id) || [];
    const head = headOf.get(id);
    return head ? [head] : [];
  };
  const bySection = new Map(SECTIONS.map((s) => [s.key, []]));

  accounts.forEach((account) => {
    const key = sectionOf(account, incomeTaxAccountNumbers);
    if (!key) return;
    const own = totalsById.get(String(account._id)) || { debit: 0, credit: 0 };
    // a head only groups its sub accounts; a legacy head that still carries postings is kept so nothing is dropped
    if (isHeadAccount(account) && !own.debit && !own.credit) return;
    // a head takes the category of its sub accounts
    const headPath = pathOf(String(account._id)).map((head) =>
      accountInfo({ ...head, category: account.category, isContra: false, subAccount: [1] })
    );
    bySection.get(key).push({
      account: accountInfo(account),
      accountNumber: account.accountNumber,
      balance: signedBalance(own.debit, own.credit, account),
      headAccount: headPath.length > 0 ? headPath[headPath.length - 1] : null,
      headPath,
    });
  });

  const sections = SECTIONS.map(({ key, title }) => {
    const items = bySection
      .get(key)
      .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber), undefined, { numeric: true }));
    return { key, title, accounts: items, total: items.reduce((sum, item) => sum + item.balance, 0) };
  });

  const total = (key) => sections.find((s) => s.key === key).total;
  // revenue before and after the contra accounts (sales discount, sales return): a contra balance is negative here
  const revenueItems = sections.find((s) => s.key === SECTION.REVENUE).accounts;
  const contraBalance = revenueItems.filter((i) => i.account.isContra).reduce((sum, i) => sum + i.balance, 0);
  const grossProfit = total(SECTION.REVENUE) - total(SECTION.DIRECT_COST);
  const profitAfterOpex = grossProfit - total(SECTION.OPEX);
  const profitNett = profitAfterOpex + total(SECTION.OTHER_INCOME) - total(SECTION.OTHER_EXPENSE);
  const summary = {
    grossRevenue: total(SECTION.REVENUE) - contraBalance,
    totalContra: -contraBalance,
    netRevenue: total(SECTION.REVENUE),
    totalRevenue: total(SECTION.REVENUE),
    totalDirectCost: total(SECTION.DIRECT_COST),
    grossProfit,
    totalOpex: total(SECTION.OPEX),
    profitAfterOpex,
    totalOtherIncome: total(SECTION.OTHER_INCOME),
    totalOtherExpense: total(SECTION.OTHER_EXPENSE),
    profitNett,
    totalTaxes: total(SECTION.TAX),
    profitAfterTax: profitNett - total(SECTION.TAX),
  };

  return { sections, summary };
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

const bySection = (revenue, directCost, opex, otherIncome, otherExpense, tax) => ({
  [SECTION.REVENUE]: revenue,
  [SECTION.DIRECT_COST]: directCost,
  [SECTION.OPEX]: opex,
  [SECTION.OTHER_INCOME]: otherIncome,
  [SECTION.OTHER_EXPENSE]: otherExpense,
  [SECTION.TAX]: tax,
});
const profits = (gross, afterOpex, nett, afterTax) => ({
  grossProfit: gross,
  profitAfterOpex: afterOpex,
  profitNett: nett,
  profitAfterTax: afterTax,
});

/**
 * Texts of the report per language. Without `lang` the texts are those of the PRO-GL sheet, which mixes Indonesian and
 * English; `id` and `en` use one language for every text (section titles, total and profit rows, export headings).
 */
const LABELS = {
  sheet: {
    sections: bySection(
      'Pendapatan',
      'Beban Langsung',
      'Beban Operasional',
      'Pendapatan Lain-lain',
      'Beban Lain-lain',
      'Pajak'
    ),
    totals: bySection(
      'TOTAL PENDAPATAN',
      'TOTAL BEBAN LANGSUNG',
      'TOTAL BEBAN OPERASIONAL',
      'TOTAL OTHER INCOME',
      'TOTAL OTHER EXPENSES',
      'TOTAL TAXES'
    ),
    profits: profits('PROFIT/ LOSS GROSS', 'PROFIT/LOSS AFTER OPEX', 'PROFIT/ LOSS NETT', 'PROFIT/LOSS AFTER TAX'),
    subtotal: 'SUB TOTAL',
    taxTitle: 'TAXES',
    report: {
      title: 'PROFIT & LOSS',
      period: 'PERIODE',
      until: 'S/D',
      currency: '(dalam Rupiah)',
      number: 'Account Number',
      name: 'Account Name',
      debit: 'Debit',
      credit: 'Credit',
    },
  },
  id: {
    sections: bySection(
      'Pendapatan',
      'Beban Langsung',
      'Beban Operasional',
      'Pendapatan Lain-lain',
      'Beban Lain-lain',
      'Pajak'
    ),
    totals: bySection(
      'TOTAL PENDAPATAN',
      'TOTAL BEBAN LANGSUNG',
      'TOTAL BEBAN OPERASIONAL',
      'TOTAL PENDAPATAN LAIN-LAIN',
      'TOTAL BEBAN LAIN-LAIN',
      'TOTAL PAJAK'
    ),
    profits: profits(
      'LABA/RUGI KOTOR',
      'LABA/RUGI SETELAH BEBAN OPERASIONAL',
      'LABA/RUGI BERSIH',
      'LABA/RUGI SETELAH PAJAK'
    ),
    subtotal: 'SUB TOTAL',
    taxTitle: 'PAJAK',
    report: {
      title: 'LAPORAN LABA RUGI',
      period: 'PERIODE',
      until: 'S/D',
      currency: '(dalam Rupiah)',
      number: 'Nomor Akun',
      name: 'Nama Akun',
      debit: 'Debit',
      credit: 'Kredit',
    },
  },
  en: {
    sections: bySection('Revenue', 'Direct Costs', 'Operating Expenses', 'Other Income', 'Other Expenses', 'Taxes'),
    totals: bySection(
      'TOTAL REVENUE',
      'TOTAL DIRECT COSTS',
      'TOTAL OPERATING EXPENSES',
      'TOTAL OTHER INCOME',
      'TOTAL OTHER EXPENSES',
      'TOTAL TAXES'
    ),
    profits: profits(
      'GROSS PROFIT/LOSS',
      'PROFIT/LOSS AFTER OPERATING EXPENSES',
      'NET PROFIT/LOSS',
      'PROFIT/LOSS AFTER TAX'
    ),
    subtotal: 'SUB TOTAL',
    taxTitle: 'TAXES',
    report: {
      title: 'PROFIT & LOSS',
      period: 'PERIOD',
      until: 'TO',
      currency: '(in Rupiah)',
      number: 'Account Number',
      name: 'Account Name',
      debit: 'Debit',
      credit: 'Credit',
    },
  },
};
const labelsOf = (lang) => LABELS[lang] || LABELS.sheet;
// the column (debit / credit) where a positive amount of a section is shown; a negative amount goes to the other one
const SECTION_SIDE = {
  [SECTION.REVENUE]: 'credit',
  [SECTION.DIRECT_COST]: 'debit',
  [SECTION.OPEX]: 'debit',
  [SECTION.OTHER_INCOME]: 'credit',
  [SECTION.OTHER_EXPENSE]: 'debit',
  [SECTION.TAX]: 'debit',
};
// the profit row that follows the total row of a section
const PROFIT_AFTER = {
  [SECTION.DIRECT_COST]: 'grossProfit',
  [SECTION.OPEX]: 'profitAfterOpex',
  [SECTION.OTHER_EXPENSE]: 'profitNett',
  [SECTION.TAX]: 'profitAfterTax',
};

/**
 * The report as the flat list of rows of the PRO-GL "PROFIT LOSS" sheet: a head account, its sub accounts and a
 * SUB TOTAL, accounts without a head on their own, then the totals and profit lines. Used by the exports.
 * @param {{sections: Array<Object>, summary: Object, lang?: string, precision?: number}} report result of `buildProfitLoss`;
 *   `lang` is `id`, `en` or absent for the texts of the sheet; `precision` = decimal places of the amounts (default 2)
 * @returns {Array<{type: string, key: string|null, groupId: *, parentId: *, account: Object|null, label: string, amount: number|null, debit: number|null, credit: number|null}>}
 */
const buildRows = ({ sections, summary, lang, precision = DEFAULT_PRECISION }) => {
  const labels = labelsOf(lang);
  const rows = [];
  // `key` names a total or profit row, `groupId` the head account a head / sub total row belongs to, `parentId` the
  // head account a row sits under and `depth` its nesting level (0 = top level), so that a client does not have to
  // derive them from the order of the rows
  const push = (
    type,
    account,
    label,
    rawAmount = null,
    side = null,
    { key = null, groupId = null, parentId = null, depth = 0 } = {}
  ) => {
    if (rawAmount === null) {
      rows.push({ type, key, groupId, parentId, depth, account, label, amount: null, debit: null, credit: null });
      return;
    }
    const amount = roundMoney(rawAmount, precision);
    // a positive amount goes to the column of the section, a negative one to the other column
    const natural = Math.max(amount, 0);
    const opposite = Math.max(-amount, 0);
    const isDebitSide = side === 'debit';
    rows.push({
      type,
      key,
      groupId,
      parentId,
      depth,
      account,
      label,
      amount,
      debit: isDebitSide ? natural : opposite,
      credit: isDebitSide ? opposite : natural,
    });
  };

  sections.forEach((section) => {
    if (section.key === SECTION.TAX) push(ROW.TITLE, null, labels.taxTitle, null, null, { key: section.key });
    // A tree of heads (every level of the hierarchy) and accounts. The tax accounts hang under the head of the other
    // expenses (8-10000) in the chart of accounts, but the report shows them as a group of their own, so they are listed
    // without a head.
    const grouped = section.key !== SECTION.TAX;
    const groups = new Map();
    const roots = [];
    section.accounts.forEach((item) => {
      let children = roots;
      (grouped ? item.headPath || (item.headAccount ? [item.headAccount] : []) : []).forEach((head) => {
        const key = String(head.id);
        if (!groups.has(key)) {
          const group = { number: head.accountNumber, head, children: [] };
          groups.set(key, group);
          children.push(group);
        }
        children = groups.get(key).children;
      });
      children.push({ number: item.accountNumber, item });
    });
    const byNumber = (a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
    // raw balance of a unit: subtotals add up the raw balances of every account below the head
    const balanceOf = (unit) => (unit.item ? unit.item.balance : unit.children.reduce((sum, c) => sum + balanceOf(c), 0));
    const emit = (unit, depth, parentId) => {
      if (unit.item) {
        push(ROW.ACCOUNT, unit.item.account, unit.item.account.name, unit.item.balance, SECTION_SIDE[section.key], {
          parentId,
          depth,
        });
        return;
      }
      const groupId = unit.head.id;
      push(ROW.HEAD, unit.head, unit.head.name, null, null, { groupId, parentId, depth });
      unit.children.sort(byNumber).forEach((child) => emit(child, depth + 1, groupId));
      push(ROW.SUBTOTAL, null, labels.subtotal, balanceOf(unit), SECTION_SIDE[section.key], { groupId, parentId, depth });
    };
    roots.sort(byNumber).forEach((unit) => emit(unit, 0, null));
    push(ROW.TOTAL, null, labels.totals[section.key], section.total, SECTION_SIDE[section.key], { key: section.key });
    if (PROFIT_AFTER[section.key]) {
      const field = PROFIT_AFTER[section.key];
      push(ROW.PROFIT, null, labels.profits[field], summary[field], 'credit', { key: field });
      push(ROW.BLANK, null, '');
    }
  });
  return rows;
};

/**
 * Sections of the income statement as the report screen and the exports show them (PRO-131): the order of the report,
 * the Indonesian label, the side a positive amount is on, and the section of `buildProfitLoss` it is built from.
 */
const STATEMENT_SECTIONS = [
  { key: 'pendapatan', label: 'Pendapatan usaha', normal: 'credit', section: SECTION.REVENUE },
  { key: 'hpp', label: 'Harga pokok penjualan', normal: 'debit', section: SECTION.DIRECT_COST },
  { key: 'beban', label: 'Beban operasional', normal: 'debit', section: SECTION.OPEX },
  { key: 'lainMasuk', label: 'Pendapatan lain-lain', normal: 'credit', section: SECTION.OTHER_INCOME },
  { key: 'lainKeluar', label: 'Beban lain-lain', normal: 'debit', section: SECTION.OTHER_EXPENSE },
  { key: 'pajak', label: 'Beban pajak penghasilan', normal: 'debit', section: SECTION.TAX },
];

/** Label of a result row, in the order it is shown after its section. */
const STATEMENT_RESULTS = {
  laba_kotor: 'Laba kotor',
  laba_operasional: 'Laba operasional',
  laba_sebelum_pajak: 'Laba sebelum pajak penghasilan',
  laba_bersih: 'Laba bersih setelah pajak',
};

/** The result row that follows a section in the report (§3.2 of the specification). */
const RESULT_AFTER = { hpp: 'laba_kotor', beban: 'laba_operasional', lainKeluar: 'laba_sebelum_pajak' };

/**
 * The income statement of one range: the sections of §3.2 with one row per account, and the totals of §4.1. The
 * balances are signed the way they are shown (expenses positive), amounts rounded to the precision of the site.
 * @param {{sections: Array<Object>, summary: Object, precision?: number}} report result of `buildProfitLoss`
 * @returns {{sections: Array<Object>, totals: Object}}
 */
const buildStatement = ({ sections, summary, precision = DEFAULT_PRECISION }) => {
  const totalOf = (key) => sections.find((s) => s.key === key).total;
  const money = (value) => roundMoney(value, precision);
  return {
    sections: STATEMENT_SECTIONS.map(({ key, label, normal, section }) => {
      const found = sections.find((s) => s.key === section);
      return {
        key,
        label,
        normal,
        total: money(found.total),
        accounts: found.accounts.map((item) => ({
          id: item.account.id,
          code: item.account.accountNumber,
          name: item.account.name,
          category: (item.account.category && item.account.category.name) || null,
          balance: money(item.balance),
        })),
      };
    }),
    totals: {
      pendapatan: money(totalOf(SECTION.REVENUE)),
      hpp: money(totalOf(SECTION.DIRECT_COST)),
      beban: money(totalOf(SECTION.OPEX)),
      lain_masuk: money(totalOf(SECTION.OTHER_INCOME)),
      lain_keluar: money(totalOf(SECTION.OTHER_EXPENSE)),
      pajak: money(totalOf(SECTION.TAX)),
      laba_kotor: money(summary.grossProfit),
      laba_operasional: money(summary.profitAfterOpex),
      laba_sebelum_pajak: money(summary.profitNett),
      laba_bersih: money(summary.profitAfterTax),
    },
  };
};

const STATEMENT_ROW = {
  SECTION: 'section',
  ACCOUNT: 'account',
  TOTAL: 'total',
  RESULT: 'result',
  GRAND: 'grand',
};

/**
 * The income statement as the flat list of rows the screen and the exports show (§5.4): section title, its accounts
 * (mode `rinci` only), the total of the section, and the result rows after the sections of §3.2. Each row carries the
 * amount of the period and, when a comparison range was asked for, that of the comparison, the change and the change in
 * percent (`null` when the comparison is 0, shown as "–").
 * @param {Object} params
 * @param {Object} params.statement statement of the period (`buildStatement` plus `label`)
 * @param {Object} [params.compare] statement of the comparison range
 * @param {string} [params.mode] `rinci` (accounts) or `ringkas` (totals only)
 * @param {boolean} [params.hideZero] leave out accounts that are zero in both ranges
 * @returns {Array<{type: string, key: string|null, code: string|null, label: string, amount: number|null,
 *   compare: number|null, change: number|null, percent: number|null}>}
 */
const buildStatementRows = ({ statement, compare = null, mode = 'rinci', hideZero = true }) => {
  const rows = [];
  const compareSection = (key) => (compare ? compare.sections.find((s) => s.key === key) : null);
  const push = (type, { key = null, code = null, label, amount = null, compareAmount = null }) => {
    const change = compare ? (amount || 0) - (compareAmount || 0) : null;
    rows.push({
      type,
      key,
      code,
      label,
      amount,
      compare: compare ? compareAmount || 0 : null,
      change,
      percent: compare && compareAmount ? change / Math.abs(compareAmount) : null,
    });
  };

  statement.sections.forEach((section) => {
    const other = compareSection(section.key);
    push(STATEMENT_ROW.SECTION, { key: section.key, label: section.label });
    if (mode !== 'ringkas') {
      const byCode = new Map((other ? other.accounts : []).map((a) => [a.code, a]));
      const codes = new Set(section.accounts.map((a) => a.code));
      const extra = (other ? other.accounts : []).filter((a) => !codes.has(a.code));
      // an account that only has postings in one of the ranges is shown in both, with 0 in the other one
      [...section.accounts, ...extra]
        .map((account) => ({
          account,
          amount: codes.has(account.code) ? account.balance : 0,
          compareAmount: (byCode.get(account.code) || {}).balance || 0,
        }))
        .filter((row) => !hideZero || row.amount || row.compareAmount)
        .sort((a, b) => String(a.account.code).localeCompare(String(b.account.code), undefined, { numeric: true }))
        .forEach(({ account, amount, compareAmount }) =>
          push(STATEMENT_ROW.ACCOUNT, {
            key: section.key,
            code: account.code,
            label: account.name,
            amount,
            compareAmount,
          })
        );
    }
    push(STATEMENT_ROW.TOTAL, {
      key: section.key,
      label: `Total ${section.label.toLowerCase()}`,
      amount: section.total,
      compareAmount: other ? other.total : null,
    });
    const result = RESULT_AFTER[section.key];
    if (result) {
      push(STATEMENT_ROW.RESULT, {
        key: result,
        label: STATEMENT_RESULTS[result],
        amount: statement.totals[result],
        compareAmount: compare ? compare.totals[result] : null,
      });
    }
  });
  push(STATEMENT_ROW.GRAND, {
    key: 'laba_bersih',
    label: STATEMENT_RESULTS.laba_bersih,
    amount: statement.totals.laba_bersih,
    compareAmount: compare ? compare.totals.laba_bersih : null,
  });
  return rows;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const parts = (value) => {
  const d = new Date(value);
  return { day: d.getDate(), month: d.getMonth(), year: d.getFullYear(), date: d };
};
const isLastOfMonth = (p) => p.day === new Date(p.year, p.month + 1, 0).getDate();

/** @returns {string} the long date of a report heading: `1 Nov 2026` */
const longDay = (value) => {
  const p = parts(value);
  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
};

/**
 * Short label of a range for a column heading (§5.4): a full month is `Nov 2026`, a full year `2026`, a range inside
 * one month `1–4 Nov 2026`, anything else `1 Nov 2026 s.d. 4 Des 2026`.
 * @param {Date|string} from
 * @param {Date|string} to
 * @returns {string}
 */
const periodLabel = (from, to) => {
  const a = parts(from);
  const b = parts(to);
  if (a.year === b.year && a.month === 0 && a.day === 1 && b.month === 11 && b.day === 31) return `${a.year}`;
  if (a.year === b.year && a.month === b.month) {
    if (a.day === 1 && isLastOfMonth(b)) return `${MONTHS[a.month]} ${a.year}`;
    return `${a.day}–${b.day} ${MONTHS[a.month]} ${a.year}`;
  }
  return `${longDay(from)} s.d. ${longDay(to)}`;
};

module.exports = {
  INCOME_TAX_ACCOUNT_NUMBERS,
  STATEMENT_SECTIONS,
  STATEMENT_RESULTS,
  RESULT_AFTER,
  buildStatement,
  buildStatementRows,
  STATEMENT_ROW,
  periodLabel,
  longDay,
  LABELS,
  labelsOf,
  paginateRows,
  PERIOD,
  ROW,
  resolvePeriod,
  buildRows,
  SECTION,
  SECTIONS,
  P_AND_L_CATEGORY_IDS,
  sectionOf,
  buildProfitLoss,
};
