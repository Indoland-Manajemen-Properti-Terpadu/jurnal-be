const {
  headPathResolver,
  buildPeriodLines,
  buildBalanceSheet,
} = require('../../../src/modules/balanceSheet/balanceSheet.calc');

const categories = new Map(
  Object.entries({
    kb: { categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
    ar: { categoryID: 'AR', name: 'Akun Piutang', isDebit: true },
    at: { categoryID: 'AT', name: 'Aktiva Tetap', isDebit: true },
    ap: { categoryID: 'AP', name: 'Akun Hutang', isDebit: false },
    kjp: { categoryID: 'KJP', name: 'Kewajiban Jangka Panjang', isDebit: false },
    eku: { categoryID: 'EKU', name: 'Ekuitas', isDebit: false },
    pdp: { categoryID: 'PDP', name: 'Pendapatan', isDebit: false },
    bop: { categoryID: 'BOP', name: 'Beban', isDebit: true },
  })
);
const account = (id, accountNumber, category, extra = {}) => ({
  _id: id,
  accountNumber,
  name: `Akun ${id}`,
  category,
  subAccount: [],
  ...extra,
});
const accounts = [
  account('bank', '1-10001', 'kb', { isBankAccount: true }),
  account('bank2', '1-10002', 'kb', { isBankAccount: true }),
  account('ar', '1-10100', 'ar'),
  account('unused', '1-10999', 'ar'),
  account('fixed', '1-20000', 'at'),
  account('ap', '2-10000', 'ap'),
  account('loan', '2-90000', 'kjp'),
  account('eku', '3-10000', 'eku'),
  account('rev', '4-10000', 'pdp'),
  account('exp', '6-10000', 'bop'),
];
const headPathOf = headPathResolver(accounts);
const period = (totals, includeAll = false) =>
  buildPeriodLines({
    accounts,
    categoriesById: categories,
    totalsById: new Map(Object.entries(totals)),
    headPathOf,
    includeAll,
  });

// October: assets 1000+500+2000 = 3500, liabilities 800+200, equity 2000 + profit (700 - 200) = 2500 -> 3500
const october = period({
  bank: { debit: 1000, credit: 0 },
  ar: { debit: 500, credit: 0 },
  fixed: { debit: 2000, credit: 0 },
  ap: { debit: 0, credit: 800 },
  loan: { debit: 0, credit: 200 },
  eku: { debit: 0, credit: 2000 },
  rev: { debit: 0, credit: 700 },
  exp: { debit: 200, credit: 0 },
});
// September: half of everything
const september = period({
  bank: { debit: 400, credit: 0 },
  ar: { debit: 250, credit: 0 },
  ap: { debit: 0, credit: 400 },
  eku: { debit: 0, credit: 1000 },
  rev: { debit: 0, credit: 100 },
});

describe('buildPeriodLines', () => {
  test('the net profit is revenue minus expense and revenue and expense are no lines', () => {
    expect(october.netProfit).toBe(500);
    expect(october.lines.map((l) => l.accountNumber)).not.toContain('4-10000');
  });

  test('groups: current / non current assets, short / long term liabilities', () => {
    const groupOf = (n) => october.lines.find((l) => l.accountNumber === n).group;
    expect(groupOf('1-10001')).toBe('currentAssets');
    expect(groupOf('1-20000')).toBe('nonCurrentAssets');
    expect(groupOf('2-10000')).toBe('currentLiabilities');
    expect(groupOf('2-90000')).toBe('longTermLiabilities');
    expect(groupOf('3-10000')).toBe('equity');
  });

  test('a bank account with a negative balance becomes Cerukan Bank under the short term liabilities', () => {
    const { lines } = period({ bank: { debit: 0, credit: 300 } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      group: 'currentLiabilities',
      section: 'liabilities',
      balance: 300,
      reclassified: true,
      categoryName: 'Cerukan Bank',
    });
  });

  test('only accounts with postings, unless every account is asked for', () => {
    expect(october.lines.map((l) => l.accountNumber)).not.toContain('1-10999');
    expect(period({}, true).lines.map((l) => l.accountNumber)).toContain('1-10999');
  });
});

describe('buildBalanceSheet', () => {
  test('separates current-year profit from unclosed earlier profit without changing equity total', () => {
    const report = buildBalanceSheet({ current: { ...october, netProfit: 700, currentYearProfit: 500 }, precision: 2 });
    expect(report.equity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accountName: 'Laba Tahun Berjalan', balance: 500, derived: true }),
        expect.objectContaining({ accountName: 'Laba Periode Lalu (belum ditutup)', balance: 200, derived: false }),
      ])
    );
    expect(report.totalEquity).toBe(2700);
  });

  test('comparison keeps both profit lines distinct', () => {
    const report = buildBalanceSheet({
      current: { ...october, netProfit: 700, currentYearProfit: 500 },
      compare: { ...september, netProfit: 250, currentYearProfit: 100 },
      precision: 2,
    });
    expect(report.equity.find((line) => line.accountName === 'Laba Tahun Berjalan')).toMatchObject({
      balance: 500,
      compareBalance: 100,
    });
    expect(report.equity.find((line) => line.accountName === 'Laba Periode Lalu (belum ditutup)')).toMatchObject({
      balance: 200,
      compareBalance: 150,
    });
  });

  test('without comparison: totals balance, no comparison fields', () => {
    const report = buildBalanceSheet({ current: october, precision: 2 });
    expect(report.totalAssets).toBe(3500);
    expect(report.totalLiabilities).toBe(1000);
    expect(report.totalEquity).toBe(2500);
    expect(report.totalLiabilitiesAndEquity).toBe(3500);
    expect(report.assets.currentAssets[0]).not.toHaveProperty('compareBalance');
    expect(report.totals.assets).toEqual({ balance: 3500 });
    expect(report.equity[report.equity.length - 1]).toMatchObject({ accountName: 'Laba Tahun Berjalan', balance: 500 });
  });

  test('with comparison: every line and total has the other balance, the change and the percentage', () => {
    const report = buildBalanceSheet({ current: october, compare: september, precision: 2 });
    const bank = report.assets.currentAssets.find((l) => l.accountNumber === '1-10001');
    expect(bank).toMatchObject({ balance: 1000, compareBalance: 400, change: 600, changePercent: 150 });
    // no balance on the comparison date: no percentage
    const fixed = report.assets.nonCurrentAssets[0];
    expect(fixed).toMatchObject({ balance: 2000, compareBalance: 0, change: 2000, changePercent: null });
    expect(report.totals.assets).toMatchObject({ balance: 3500, compareBalance: 650, change: 2850 });
    const profit = report.equity.find((l) => l.accountId === null);
    expect(profit).toMatchObject({ balance: 500, compareBalance: 100, change: 400, changePercent: 400 });
  });

  test('a decrease has a negative change and percentage', () => {
    const report = buildBalanceSheet({ current: september, compare: october, precision: 2 });
    const bank = report.assets.currentAssets.find((l) => l.accountNumber === '1-10001');
    expect(bank).toMatchObject({ balance: 400, compareBalance: 1000, change: -600, changePercent: -60 });
  });

  test('a line that only exists on the comparison date is listed with balance 0', () => {
    const report = buildBalanceSheet({ current: september, compare: october, precision: 2 });
    const fixed = report.assets.nonCurrentAssets[0];
    expect(fixed).toMatchObject({ balance: 0, compareBalance: 2000, change: -2000, changePercent: -100 });
  });

  test('an account can be a bank on one date and Cerukan Bank on the other', () => {
    const report = buildBalanceSheet({
      current: period({ bank: { debit: 100, credit: 0 } }),
      compare: period({ bank: { debit: 0, credit: 50 } }),
      precision: 2,
    });
    expect(report.assets.currentAssets[0]).toMatchObject({ balance: 100, compareBalance: 0 });
    expect(report.liabilities[0]).toMatchObject({ balance: 0, compareBalance: 50, reclassified: true });
    expect(report.overdrafts).toEqual([]);
  });

  test('current bank overdrafts appear in the FE callout with positive rounded balances', () => {
    const report = buildBalanceSheet({
      current: period({ bank: { debit: 0, credit: 50.125 }, bank2: { debit: 0, credit: 25 } }),
      precision: 2,
      summary: true,
    });
    expect(report.overdrafts).toEqual([
      { accountNumber: '1-10001', accountName: 'Akun bank', balance: 50.13 },
      { accountNumber: '1-10002', accountName: 'Akun bank2', balance: 25 },
    ]);
    expect(report.totalLiabilities).toBe(75.13);
  });

  test('accounts with unknown categories appear in the FE warning without changing the report totals', () => {
    const unknown = account('unknown', '1-99999', 'other');
    const current = buildPeriodLines({
      accounts: [unknown],
      categoriesById: new Map([['other', { categoryID: 'OTHER', name: 'Kategori Baru', isDebit: true }]]),
      totalsById: new Map([['unknown', { debit: 125, credit: 0 }]]),
      headPathOf: () => [],
    });
    const report = buildBalanceSheet({
      current: period({}),
      compare: { ...current, date: '2026-10-31' },
      precision: 2,
    });
    expect(report.unmapped).toEqual([
      {
        accountNumber: '1-99999',
        accountName: 'Akun unknown',
        date: '2026-10-31',
        period: 'comparison',
        status: 'Periksa akun',
        balance: 125,
      },
    ]);
    expect(report.assets.currentAssets).toEqual([]);
    expect(report.totals.assets).toMatchObject({ balance: 0, compareBalance: 0 });
  });

  test('negative cash stays in assets and a credit allowance reduces receivables', () => {
    const fixtureAccounts = [account('cash', 'cash', 'kb'), account('ar', 'ar', 'ar'), account('allow', '1-10201', 'ar')];
    const current = buildPeriodLines({
      accounts: fixtureAccounts,
      categoriesById: categories,
      headPathOf: () => [],
      totalsById: new Map([
        ['cash', { credit: 300 }],
        ['ar', { debit: 500.25 }],
        ['allow', { credit: 100 }],
      ]),
    });
    const report = buildBalanceSheet({ current, precision: 2 });
    expect(report.totalAssets).toBe(100.25);
    expect(report.overdrafts).toEqual([]);
    expect(report.cashWarnings[0]).toMatchObject({ balance: -300 });
  });

  test('fund restrictions survive closing and a deposit changes group at the twelve-month boundary', () => {
    const fixtureAccounts = [
      account('income', '4-20012', 'pdp'),
      account('reserve', '3-10001', 'eku'),
      account('retained', '3-10002', 'eku'),
      account('deposit', 'deposit', 'all', { depositMaturityDate: '2027-11-04' }),
    ];
    const categoriesById = new Map([...categories, ['all', { categoryID: 'ALL', isDebit: true }]]);
    const snapshot = (asOf, deposit) =>
      buildPeriodLines({
        asOf,
        accounts: fixtureAccounts,
        categoriesById,
        headPathOf: () => [],
        nonprofit: true,
        totalsById: new Map([
          ['income', { debit: 4, credit: 4, nonClosingNet: 4 }],
          ['retained', { credit: 30 }],
          ['reserve', { credit: 10 }],
          ['deposit', { debit: deposit }],
        ]),
      });
    const report = buildBalanceSheet({
      current: snapshot('2026-11-04', 40.25),
      compare: snapshot('2026-10-31', 39.75),
      precision: 2,
    });
    expect(report.title).toBe('Laporan Posisi Keuangan');
    expect(report.equity.map(({ accountName, balance }) => [accountName, balance])).toEqual([
      ['Aset neto tanpa pembatasan', 26],
      ['Aset neto dengan pembatasan', 14],
    ]);
    expect(report.totals.assets).toMatchObject({ balance: 40.25, compareBalance: 39.75 });
    expect(report.assets.currentAssets[0]).toMatchObject({ balance: 40.25, compareBalance: 0 });
    expect(report.assets.nonCurrentAssets[0]).toMatchObject({ balance: 0, compareBalance: 39.75 });
  });

  test('a profit already closed into retained earnings does not create a fictitious prior-year loss', () => {
    const current = { ...period({ eku: { credit: 100 } }), currentYearProfit: 100, yearClosingNet: -100 };
    const sheet = buildBalanceSheet({ current, precision: 2 });
    expect(sheet.totalEquity).toBe(100);
    expect(sheet.equity.filter((row) => row.accountId === null).map((row) => row.balance)).toEqual([0]);
  });

  test('hide-zero keeps both quarter rupiah signs', () => {
    const report = buildBalanceSheet({ current: period({ ar: { credit: 0.25 }, bank: { debit: 0.25 } }), precision: 2 });
    expect(report.assets.currentAssets.map((line) => line.balance)).toEqual([0.25, -0.25]);
  });

  test('zero balances are hidden unless showZero is on', () => {
    const hidden = buildBalanceSheet({
      current: period({ ar: { debit: 5, credit: 5 }, bank: { debit: 10, credit: 0 } }),
      precision: 2,
    });
    expect(hidden.assets.currentAssets.map((l) => l.accountNumber)).toEqual(['1-10001']);

    const shown = buildBalanceSheet({
      current: period({ ar: { debit: 5, credit: 5 }, bank: { debit: 10, credit: 0 } }, true),
      precision: 2,
      showZero: true,
    });
    expect(shown.assets.currentAssets.map((l) => l.accountNumber)).toEqual(['1-10001', '1-10002', '1-10100', '1-10999']);
  });

  test('with a comparison a line is hidden only when both dates are 0', () => {
    const report = buildBalanceSheet({
      current: period({ ar: { debit: 0, credit: 0 } }),
      compare: period({ ar: { debit: 7, credit: 0 } }),
      precision: 2,
    });
    expect(report.assets.currentAssets.map((l) => l.accountNumber)).toEqual(['1-10100']);
  });

  test('the net profit stays even when it is 0', () => {
    const report = buildBalanceSheet({ current: period({ bank: { debit: 1, credit: 0 } }), precision: 2 });
    expect(report.equity).toHaveLength(1);
    expect(report.equity[0].balance).toBe(0);
  });

  test('summary lists the categories only', () => {
    const report = buildBalanceSheet({ current: october, compare: september, precision: 2, summary: true });
    expect(report.assets.currentAssets).toEqual([]);
    expect(report.liabilities).toEqual([]);
    expect(report.equity).toEqual([]);
    expect(report.headAccounts).toEqual([]);
    expect(report.categories.map((c) => [c.group, c.categoryName, c.balance, c.compareBalance])).toEqual([
      ['currentAssets', 'Kas & Bank', 1000, 400],
      ['currentAssets', 'Akun Piutang', 500, 250],
      ['nonCurrentAssets', 'Aktiva Tetap', 2000, 0],
      ['currentLiabilities', 'Akun Hutang', 800, 400],
      ['longTermLiabilities', 'Kewajiban Jangka Panjang', 200, 0],
      ['equity', 'Ekuitas', 2500, 1100],
    ]);
    expect(report.totalAssets).toBe(3500);
  });

  test('the categories are also in the full report', () => {
    expect(buildBalanceSheet({ current: october, precision: 2 }).categories).toHaveLength(6);
  });

  test('totals add up the raw balances and round at the end', () => {
    const report = buildBalanceSheet({
      current: period({ bank: { debit: 0.4, credit: 0 }, ar: { debit: 0.4, credit: 0 }, fixed: { debit: 0.4, credit: 0 } }),
      precision: 0,
      showZero: true,
    });
    expect(report.assets.currentAssets.map((l) => l.balance)).toEqual([0, 0]);
    expect(report.totalAssets).toBe(1);
  });

  test('head accounts carry the comparison subtotal', () => {
    const tree = [
      account('head', '1-10000', 'kb', { subAccount: ['s1', 's2'] }),
      account('s1', '1-10001', 'kb'),
      account('s2', '1-10002', 'kb'),
    ];
    const path = headPathResolver(tree);
    const lines = (totals) =>
      buildPeriodLines({
        accounts: tree,
        categoriesById: categories,
        totalsById: new Map(Object.entries(totals)),
        headPathOf: path,
      });
    const report = buildBalanceSheet({
      current: lines({ s1: { debit: 100, credit: 0 }, s2: { debit: 50, credit: 0 } }),
      compare: lines({ s1: { debit: 40, credit: 0 } }),
      precision: 2,
    });
    expect(report.headAccounts).toHaveLength(1);
    expect(report.headAccounts[0]).toMatchObject({
      accountNumber: '1-10000',
      balance: 150,
      compareBalance: 40,
      change: 110,
    });
    expect(report.assets.currentAssets[0]).toMatchObject({ headAccountNumber: '1-10000' });
  });
});
