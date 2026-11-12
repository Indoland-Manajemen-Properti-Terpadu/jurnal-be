// the PDF render loads puppeteer, which Jest 26 cannot load; the export builders are tested without it
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const {
  monthsOf,
  withRange,
  budgetMonthsOf,
  budgetError,
  buildBudgetManagement,
  budgetTotals,
  sumTotals,
  compare,
  buildBudgetIncomeStatement,
  buildBudgetSummary,
} = require('../../../src/modules/budget/budget.calc');
const exporter = require('../../../src/modules/budget/budget.export');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const months = (value) => [value, ...Array(11).fill(0)];

const head = acc('head', '4-10000', cat('PDP', false), { subAccount: ['rev1'] });
const accounts = [
  head,
  acc('rev1', '4-10001', cat('PDP', false)),
  acc('disc', '4-30000', cat('PDP', false), { isContra: true }),
  acc('opex', '6-10001', cat('BOP', true)),
];
const accountsById = new Map(accounts.map((a) => [a._id, a]));
const headOf = new Map([['rev1', head]]);
const budget = {
  _id: 'b1',
  name: 'Budget 2026',
  startMonth: '2026-01',
  endMonth: '2026-12',
  lines: [
    { account: 'rev1', amounts: [1000, 2000, ...Array(10).fill(0)] },
    { account: 'disc', amounts: months(100) },
    { account: 'opex', amounts: [300, 300, ...Array(10).fill(0)] },
  ],
};

describe('budget.calc', () => {
  test('monthsOf lists every month a period touches', () => {
    expect(monthsOf('2026-01-15', '2026-03-02')).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(monthsOf('2025-12-01', '2026-01-31')).toEqual(['2025-12', '2026-01']);
  });

  test('budgetTotals puts each amount on the normal side of its account, only for months of the budget', () => {
    const totals = budgetTotals({ budget, months: ['2025-12', '2026-01', '2026-02'], accountsById });
    expect(totals.get('rev1')).toEqual({ debit: 0, credit: 3000 });
    // a contra revenue account is debit-normal, so its budget reduces revenue
    expect(totals.get('disc')).toEqual({ debit: 100, credit: 0 });
    expect(totals.get('opex')).toEqual({ debit: 600, credit: 0 });
    expect(budgetTotals({ budget, months: ['2025-01'], accountsById }).get('rev1')).toEqual({ debit: 0, credit: 0 });
  });

  test('budget lines of unknown accounts are ignored', () => {
    const totals = budgetTotals({
      budget: { startMonth: '2026-01', endMonth: '2026-12', lines: [{ account: 'gone', amounts: months(5) }] },
      months: ['2026-01'],
      accountsById,
    });
    expect(totals.size).toBe(0);
  });

  test('sumTotals adds debit and credit per account', () => {
    const a = new Map([['x', { debit: 1, credit: 2 }]]);
    const b = new Map([
      ['x', { debit: 3, credit: 0 }],
      ['y', { debit: 0, credit: 5 }],
    ]);
    expect(sumTotals([a, b])).toEqual(
      new Map([
        ['x', { debit: 4, credit: 2 }],
        ['y', { debit: 0, credit: 5 }],
      ])
    );
  });

  test('compare: variance, percentage and whether it is good news', () => {
    expect(compare(1000, 1200, true)).toEqual({ budget: 1000, actual: 1200, variance: 200, percent: 120, favorable: true });
    expect(compare(1000, 1200, false).favorable).toBe(false);
    expect(compare(0, 50, false)).toMatchObject({ percent: null, variance: 50, favorable: false });
  });

  test('income statement puts the budget next to the actual of each row', () => {
    const actualById = new Map([
      ['rev1', { debit: 0, credit: 2500 }],
      ['opex', { debit: 700, credit: 0 }],
    ]);
    const budgetById = budgetTotals({ budget, months: ['2026-01', '2026-02'], accountsById });
    const report = buildBudgetIncomeStatement({ accounts, headOf, actualById, budgetById, lang: 'id' });

    const row = (type, id) =>
      report.rows.find((r) => r.type === type && ((r.account && r.account.id === id) || r.key === id || r.groupId === id));
    expect(row('account', 'rev1')).toMatchObject({ budget: 3000, actual: 2500, variance: -500, favorable: false });
    expect(row('account', 'opex')).toMatchObject({ budget: 600, actual: 700, variance: 100, favorable: false });
    expect(row('subtotal', 'head')).toMatchObject({ budget: 3000, actual: 2500 });
    expect(row('total', 'revenue')).toMatchObject({ budget: 2900, actual: 2500, favorable: false });
    expect(row('head', 'head')).toMatchObject({ budget: null, actual: null, variance: null });
    expect(report.rows.every((r) => !('debit' in r) && !('credit' in r))).toBe(true);

    expect(report.summary.totalOpex).toMatchObject({ budget: 600, actual: 700, favorable: false });
    expect(report.summary.profitAfterOpex).toMatchObject({ budget: 2300, actual: 1800, favorable: false });
    expect(report.sections.find((s) => s.key === 'revenue')).toMatchObject({ budget: 2900, actual: 2500 });
  });

  test('summary compares income, cost and profit per month and for the period', () => {
    const actualByMonth = new Map([
      [
        '2026-01',
        new Map([
          ['rev1', { debit: 0, credit: 1200 }],
          ['opex', { debit: 250, credit: 0 }],
        ]),
      ],
      ['2026-02', new Map([['rev1', { debit: 0, credit: 1500 }]])],
    ]);
    const summary = buildBudgetSummary({ accounts, headOf, budget, months: ['2026-01', '2026-02'], actualByMonth });

    expect(summary.months[0]).toMatchObject({
      month: '2026-01',
      income: { budget: 900, actual: 1200, variance: 300, favorable: true },
      expense: { budget: 300, actual: 250, variance: -50, favorable: true },
      profit: { budget: 600, actual: 950 },
    });
    expect(summary.months[1].income).toMatchObject({ budget: 2000, actual: 1500 });
    expect(summary.totals).toMatchObject({
      income: { budget: 2900, actual: 2700 },
      expense: { budget: 600, actual: 250 },
      profit: { budget: 2300, actual: 2450, favorable: true },
    });
  });
});

describe('budget.export', () => {
  const actualById = new Map([['rev1', { debit: 0, credit: 2500 }]]);
  const budgetById = budgetTotals({ budget, months: ['2026-01'], accountsById });
  const report = {
    ...buildBudgetIncomeStatement({ accounts, headOf, actualById, budgetById, lang: 'en' }),
    budget: { name: 'Budget <2026>', startMonth: '2026-01', endMonth: '2026-12' },
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    lang: 'en',
  };

  test('sheet rows carry budget, actual, variance and percentage', () => {
    const rows = exporter.dataRows(report);
    expect(rows.find((r) => r[0] === '4-10001')).toEqual(['4-10001', 'rev1', 1000, 2500, 1500, 250]);
    expect(rows.find((r) => r[0] === '4-10000')).toEqual(['4-10000', 'head', '', '', '', '']);
  });

  test('html escapes texts and names the budget', () => {
    const html = exporter.toHtml(report, 'PT A');
    expect(html).toContain('Budget: Budget &lt;2026&gt; (Jan 2026 - Dec 2026)');
    expect(html).toContain('BUDGET VS ACTUAL INCOME STATEMENT');
    expect(exporter.fileName(report, 'xlsx')).toBe('budget-income-statement-20260101-20260131.xlsx');
  });
});

describe('budget range', () => {
  const q2 = { startMonth: '2016-04', endMonth: '2016-06', lines: [{ account: 'rev1', amounts: [200, 80, 40] }] };

  test('a budget covers its months, also across a year end', () => {
    expect(budgetMonthsOf(q2)).toEqual(['2016-04', '2016-05', '2016-06']);
    expect(budgetMonthsOf({ startMonth: '2025-11', endMonth: '2026-02' })).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  test('budgetError: order of months, at most 12 months, one amount per month', () => {
    expect(budgetError(q2)).toBeNull();
    expect(budgetError({ ...q2, endMonth: '2016-03' })).toMatch(/tidak boleh sebelum/);
    expect(budgetError({ startMonth: '2016-01', endMonth: '2017-01', lines: [] })).toMatch(/maksimal 12 bulan/);
    expect(budgetError({ ...q2, lines: [{ account: 'rev1', amounts: [1, 2] }] })).toMatch(/harus berisi 3 nilai/);
  });

  test('budgetTotals counts only the months a period shares with the budget', () => {
    const totals = budgetTotals({ budget: q2, months: ['2016-03', '2016-04', '2016-05'], accountsById });
    expect(totals.get('rev1')).toEqual({ debit: 0, credit: 280 });
  });
});

describe('buildBudgetManagement', () => {
  const q2 = {
    startMonth: '2016-04',
    endMonth: '2016-06',
    lines: [
      { account: 'rev1', amounts: [200, 80, 40] },
      { account: 'disc', amounts: [5, 0, 0] },
      { account: 'opex', amounts: [4, 4, 4] },
    ],
  };
  const report = buildBudgetManagement({ accounts, headOf, budget: q2, lang: 'en' });
  const row = (type, id) =>
    report.rows.find((r) => r.type === type && ((r.account && r.account.id === id) || r.key === id || r.groupId === id));

  test('one amount per month and a total for every row', () => {
    expect(report.months).toEqual(['2016-04', '2016-05', '2016-06']);
    expect(row('account', 'rev1')).toMatchObject({ amounts: [200, 80, 40], total: 320 });
    // a contra revenue account reduces revenue, so it shows negative, as in the Mekari Jurnal budget report
    expect(row('account', 'disc')).toMatchObject({ amounts: [-5, 0, 0], total: -5 });
    expect(row('total', 'revenue')).toMatchObject({ amounts: [195, 80, 40], total: 315 });
    expect(row('profit', 'profitAfterOpex')).toMatchObject({ amounts: [191, 76, 36], total: 303 });
    expect(row('head', 'head')).toMatchObject({ amounts: null, total: null });
  });

  test('every profit & loss account is listed, also without a budget', () => {
    const empty = buildBudgetManagement({ accounts, headOf, budget: { ...q2, lines: [] } });
    expect(empty.rows.filter((r) => r.type === 'account').map((r) => r.account.id)).toEqual(['rev1', 'disc', 'opex']);
    expect(empty.summary.profitAfterTax).toBe(0);
  });

  test('exports carry one column per month', () => {
    const full = { ...report, budget: { name: 'Q2 2016' }, lang: 'en' };
    const html = exporter.managementToHtml(full, 'PT SAMPLE DATA');
    expect(html).toContain('BUDGET Q2 2016');
    expect(html).toContain('April 2016 - June 2016');
    expect(html).toContain('(5,00)');
    expect(exporter.managementDataRows(full).find((r) => r[0] === '4-10001')).toEqual(['4-10001', 'rev1', 200, 80, 40, 320]);
    expect(exporter.managementFileName(full, 'pdf')).toBe('budget-2016-04-2016-06.pdf');
  });
});

describe('budgets without a range of months', () => {
  test('invalid months give no months instead of looping forever', () => {
    expect(monthsOf('not a date', '2026-01-31')).toEqual([]);
    expect(budgetMonthsOf({})).toEqual([]);
  });

  test('a budget saved with a calendar year covers January to December', () => {
    const legacy = withRange({ year: 2026, lines: [] });
    expect(legacy).toMatchObject({ startMonth: '2026-01', endMonth: '2026-12' });
    expect(budgetMonthsOf(legacy)).toHaveLength(12);
    const q2 = { startMonth: '2026-04', endMonth: '2026-06' };
    expect(withRange(q2)).toBe(q2);
  });
});
