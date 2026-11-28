const { buildTrialBalance, COLUMNS } = require('../../../src/modules/trialBalance/trialBalance.calc');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const map = (obj) => new Map(Object.entries(obj));

const accounts = [
  acc('cashHead', '1-10000', cat('KB', true), { subAccount: ['cash', 'bank'] }),
  acc('cash', '1-10001', cat('KB', true)),
  acc('bank', '1-10002', cat('KB', true)),
  acc('equity', '3-10001', cat('EKU', false)),
  acc('rev', '4-10001', cat('PDP', false)),
  acc('opex', '6-10001', cat('BOP', true)),
];
const openingById = map({
  cash: { debit: 1000, credit: 0 },
  bank: { debit: 500, credit: 0 },
  equity: { debit: 0, credit: 1500 },
});
const periodById = map({
  cash: { debit: 650, credit: 100 },
  bank: { debit: 0, credit: 50 },
  rev: { debit: 0, credit: 900 },
  opex: { debit: 400, credit: 0 },
});

describe('trialBalance.calc', () => {
  const result = buildTrialBalance({ accounts, openingById, periodById });
  const entry = (id) => result.entries.find((e) => e.account.id === id);

  test('lists accounts by number with the five column groups, debit and credit split by sign', () => {
    expect(result.entries.map((e) => e.account.accountNumber)).toEqual([
      '1-10000',
      '1-10001',
      '1-10002',
      '3-10001',
      '4-10001',
      '6-10001',
    ]);
    expect(entry('cash').opening).toEqual({ debit: 1000, credit: null });
    expect(entry('cash').movement).toEqual({ debit: 550, credit: null }); // 650 - 100 net
    expect(entry('cash').closing).toEqual({ debit: 1550, credit: null });
    expect(entry('equity').opening).toEqual({ debit: null, credit: 1500 });
  });

  test('a head account shows the roll up of its sub accounts', () => {
    expect(entry('cashHead').account.isHead).toBe(true);
    expect(entry('cashHead').opening).toEqual({ debit: 1500, credit: null });
    expect(entry('cashHead').closing).toEqual({ debit: 2000, credit: null }); // 1550 + 450
  });

  test('closing balance goes to profit & loss for p&l categories, balance sheet for the others', () => {
    expect(entry('rev').profitLoss).toEqual({ debit: null, credit: 900 });
    expect(entry('rev').balanceSheet).toBeNull();
    expect(entry('cash').balanceSheet).toEqual({ debit: 1550, credit: null });
    expect(entry('cash').profitLoss).toBeNull();
  });

  test('totals count every posting once (heads are not added) and the balancing row carries the profit', () => {
    expect(result.totals.opening).toEqual({ debit: 1500, credit: 1500 });
    expect(result.totals.closing).toEqual({ debit: 2000 + 400, credit: 1500 + 900 });
    expect(result.totals.profitLoss).toEqual({ debit: 400, credit: 900 });
    expect(result.profit).toBe(500);
    expect(result.balancing.profitLoss).toEqual({ debit: 500, credit: 0 });
    expect(result.balancing.balanceSheet).toEqual({ debit: 0, credit: 500 });
    // with the balancing amounts both column groups balance
    const lrDebit = result.totals.profitLoss.debit + result.balancing.profitLoss.debit;
    const lrCredit = result.totals.profitLoss.credit + result.balancing.profitLoss.credit;
    expect(lrDebit).toBe(lrCredit);
    const nrDebit = result.totals.balanceSheet.debit + result.balancing.balanceSheet.debit;
    const nrCredit = result.totals.balanceSheet.credit + result.balancing.balanceSheet.credit;
    expect(nrDebit).toBe(nrCredit);
  });

  test('accountIds keeps the account and, for a head, its sub accounts; totals follow the selection', () => {
    const filtered = buildTrialBalance({ accounts, openingById, periodById, accountIds: ['cashHead'] });
    expect(filtered.entries.map((e) => e.account.id)).toEqual(['cashHead', 'cash', 'bank']);
    expect(filtered.totals.opening).toEqual({ debit: 1500, credit: 0 });
  });

  test('every column group is present', () => {
    expect(Object.keys(entry('cash'))).toEqual(expect.arrayContaining(COLUMNS));
  });

  test('rows show only the side with an amount; zero shows on the normal side, movement stays empty', () => {
    expect(entry('equity').movement).toEqual({ debit: null, credit: null });
    expect(entry('equity').closing).toEqual({ debit: null, credit: 1500 });
    expect(entry('opex').opening).toEqual({ debit: 0, credit: null }); // expense without opening balance
    expect(entry('rev').opening).toEqual({ debit: null, credit: 0 }); // revenue without opening balance
  });
});

describe('trialBalance.calc PRO-135 statement', () => {
  // required here so the file head stays the same
  // eslint-disable-next-line global-require
  const { buildStatement } = require('../../../src/modules/trialBalance/trialBalance.calc');
  const chart = [
    acc('cash', '1-10001', { categoryID: 'KB', name: 'Kas & Bank', isDebit: true }),
    acc('retained', '3-10002', { categoryID: 'EKU', name: 'Ekuitas', isDebit: false }),
    acc('rev', '4-10001', { categoryID: 'PDP', name: 'Pendapatan', isDebit: false }),
    acc('idle', '1-10009', { categoryID: 'KB', name: 'Kas & Bank', isDebit: true }),
  ];
  // 2025 revenue 300 (earlier year), 2026 revenue 200 before the period, 100 in the period
  const opening = map({ cash: { debit: 500, credit: 0 }, rev: { debit: 0, credit: 500 } });
  const prior = map({ rev: { debit: 0, credit: 300 } });
  const period = map({ cash: { debit: 100, credit: 0 }, rev: { debit: 0, credit: 100 } });
  const run = (extra) =>
    buildStatement({ accounts: chart, openingById: opening, periodById: period, priorYearById: prior, ...extra });

  test('profit & loss opens since 1 January and the earlier years move to Laba Ditahan', () => {
    const rows = run().groups.flatMap((g) => g.rows);
    const row = (code) => rows.find((r) => r.code === code);
    expect([row('4-10001').open_credit, row('4-10001').close_credit]).toEqual([200, 300]);
    expect(row('3-10002').open_credit).toBe(300);
    expect(row('3-10002').open_debit).toBe(0);
  });

  test('the three column pairs balance and the movement keeps both sides', () => {
    const { totals, selisih } = run();
    expect(selisih).toEqual({ open: 0, move: 0, close: 0 });
    expect(totals).toMatchObject({ open_debit: 500, open_credit: 500, debit: 100, credit: 100 });
  });

  test('accounts without an amount only show with allAccounts', () => {
    expect(
      run()
        .groups.flatMap((g) => g.rows)
        .map((r) => r.code)
    ).not.toContain('1-10009');
    expect(
      run({ allAccounts: true })
        .groups.flatMap((g) => g.rows)
        .map((r) => r.code)
    ).toContain('1-10009');
  });

  test('legacy columns use the same opening', () => {
    const legacy = buildTrialBalance({ accounts: chart, openingById: opening, periodById: period, priorYearById: prior });
    expect(legacy.totals.opening).toEqual({ debit: 500, credit: 500 });
  });
});

describe('trialBalance.export PRO-135', () => {
  const XLSX = require('xlsx'); // eslint-disable-line global-require
  const exporter = require('../../../src/modules/trialBalance/trialBalance.export'); // eslint-disable-line global-require
  const { buildStatement } = require('../../../src/modules/trialBalance/trialBalance.calc'); // eslint-disable-line global-require
  const chart = [
    acc('cash', '1-10001', { categoryID: 'KB', name: 'Kas & Bank', isDebit: true }),
    acc('rev', '4-10001', { categoryID: 'PDP', name: 'Pendapatan', isDebit: false }),
  ];
  const statement = buildStatement({
    accounts: chart,
    openingById: map({ cash: { debit: 500, credit: 0 }, rev: { debit: 0, credit: 500 } }),
    periodById: map({ cash: { debit: 100, credit: 0 }, rev: { debit: 0, credit: 100 } }),
  });
  const report = {
    precision: 2,
    companyName: 'PT Contoh',
    statement: { from: '2026-11-01', to: '2026-11-30', journal_count: 2, modules: {}, ...statement },
  };

  test('file name, kop and footnote', () => {
    expect(exporter.fileName(report, 'xlsx')).toBe('neraca-saldo-2026-11-01_2026-11-30.xlsx');
    const html = exporter.toHtml(report);
    expect(html).toContain('PT Contoh');
    expect(html).toContain('Neraca Saldo');
    expect(html).toContain('Dihitung dari 2 jurnal antara 1 Nov 2026 dan 30 Nov 2026.');
    expect(html).toContain('Total Kas &amp; Bank');
  });

  test('ringkas has one row per category, rinci also the accounts', async () => {
    const rinci = await exporter.toCsv(report);
    const ringkas = await exporter.toCsv(report, { mode: 'ringkas' });
    expect(rinci).toContain('1-10001');
    expect(ringkas).not.toContain('1-10001');
    expect(ringkas).toContain('Kas & Bank (1 akun)');
    expect(rinci).toContain('Total,500.00,500.00,100.00,100.00,600.00,600.00');
  });

  test('excel carries numbers with the money format', () => {
    const ws = XLSX.read(exporter.toXlsx(report), { type: 'buffer', cellNF: true }).Sheets['Neraca Saldo'];
    expect(ws.A5.v).toBe('Kode');
    expect(ws.C5.v).toBe('Saldo awal');
    expect(ws.A8.v).toBe('1-10001');
    expect(ws.C8.z).toBe('#,##0.00;[Red](#,##0.00);"-"');
  });
});
