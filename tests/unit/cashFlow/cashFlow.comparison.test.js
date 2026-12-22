jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const moment = require('moment');
const XLSX = require('xlsx');
const { resolveCashPeriods } = require('../../../src/modules/cashFlow/cashFlow.period');
const { getCashFlow, getTransactions, updateMappings } = require('../../../src/modules/cashFlow/cashFlow.validations');
const { defaultMapping, resolveMappings } = require('../../../src/modules/cashFlow/cashFlow.mapping');
const { buildJournalCashFlow, buildPeriodColumns } = require('../../../src/modules/cashFlow/cashFlow.statement');
const { buildTable, detailRows } = require('../../../src/modules/cashFlow/cashFlow.table');
const { toXlsx, toCsv, toHtml, toPdf } = require('../../../src/modules/cashFlow/cashFlow.export');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');

const days = (range) => [range.startDate, range.endDate].map((date) => moment(date).format('YYYY-MM-DD'));
const resolve = (query) => resolveCashPeriods(query, new Date(2026, 10, 4));
test.each([
  ['this_month', '2026-11-01', '2026-11-04', '2026-10-01', '2026-10-04'],
  ['last_month', '2026-10-01', '2026-10-31', '2026-09-01', '2026-09-30'],
  ['this_quarter', '2026-10-01', '2026-11-04', '2026-07-01', '2026-08-04'],
  ['this_year', '2026-01-01', '2026-11-04', '2025-01-01', '2025-11-04'],
  ['last_year', '2025-01-01', '2025-12-31', '2024-01-01', '2024-12-31'],
])('previous_period shifts the preset %s', (period, start, end, from, to) => {
  const result = resolve({ period, comparison: 'previous_period' });
  expect(days(result.current)).toEqual([start, end]);
  expect(days(result.compare)).toEqual([from, to]);
});

test('custom ranges use equal days, previous year clamps leap day, explicit comparison uses its own dates', () => {
  const custom = { startDate: '2026-11-01', endDate: '2026-11-04' };
  expect(days(resolve({ ...custom, comparison: 'previous_period' }).compare)).toEqual(['2026-10-28', '2026-10-31']);
  expect(days(resolve({ startDate: '2024-02-01', endDate: '2024-02-29', comparison: 'previous_year' }).compare)).toEqual([
    '2023-02-01',
    '2023-02-28',
  ]);
  expect(
    days(resolve({ ...custom, comparison: 'custom', compareStartDate: '2023-06-01', compareEndDate: '2023-06-07' }).compare)
  ).toEqual(['2023-06-01', '2023-06-07']);
});

test('presets and monthly/yearly selectors stop at today, historical selections end on their last day', () => {
  expect(days(resolve({}).current)).toEqual(['2026-11-01', '2026-11-04']);
  expect(days(resolve({ comparison: 'monthly' }).current)).toEqual(['2026-06-01', '2026-11-04']);
  expect(days(resolve({ comparison: 'yearly' }).current)).toEqual(['2024-01-01', '2026-11-04']);
  expect(days(resolve({ comparison: 'monthly', startMonth: '2024-01', endMonth: '2024-02' }).current)).toEqual([
    '2024-01-01',
    '2024-02-29',
  ]);
  expect(days(resolve({ comparison: 'yearly', startYear: 2022, endYear: 2024 }).current)).toEqual([
    '2022-01-01',
    '2024-12-31',
  ]);
});
test.each([
  { comparison: 'monthly', startMonth: '2025-01', endMonth: '2026-01' },
  { comparison: 'monthly', startDate: '2025-01-31', endDate: '2026-01-01' },
  { comparison: 'yearly', startYear: 2021, endYear: 2026 },
  { comparison: 'yearly', startYear: 2026, endYear: 2025 },
  { comparison: 'yearly', startMonth: '2025-01', endMonth: '2025-04' },
  { comparison: 'custom' },
  { comparison: 'custom', compareStartDate: '2026-04-02', compareEndDate: '2026-04-01' },
  { comparison: 'custom', compareStartDate: '2023-04-02', compareEndDate: '2026-04-01' },
  { period: 'custom' },
  { startDate: '2026-01-01' },
])('rejects invalid period combination %j', (query) => expect(getCashFlow.query.validate(query).error).toBeDefined());
test('inclusive limits and a single direction override are accepted', () => {
  expect(
    getCashFlow.query.validate({ comparison: 'monthly', startMonth: '2026-01', endMonth: '2026-12' }).error
  ).toBeUndefined();
  expect(getCashFlow.query.validate({ comparison: 'yearly', startYear: 2022, endYear: 2026 }).error).toBeUndefined();
  expect(getTransactions.query.validate({ lineKey: 'customerReceipts' }).error).toBeUndefined();
  const account = '507f1f77bcf86cd799439011';
  expect(
    updateMappings.body.validate({ entries: [{ account, inflow: 'customerReceipts', outflow: null }] }).value.entries
  ).toEqual([{ account, inflow: 'customerReceipts' }]);
});

const acc = (_id, categoryID, accountNumber = _id, name = _id) => ({ _id, name, accountNumber, category: { categoryID } });
const accounts = [
  acc('bank', 'KB'),
  acc('cash', 'KB'),
  acc('ar', 'AR'),
  acc('ap', 'AP'),
  acc('expense', 'BOP'),
  acc('asset', 'AT'),
  acc('debt', 'KJP', '2-60002'),
  acc('ipl', 'PDP', '4-10001'),
  acc('water', 'PDP', '4-10003'),
];
const entry = (_id, debit, credit, amount, transactionDate = '2026-11-04') => ({
  _id,
  transactionNumber: _id,
  transactionDate,
  transactionDetail: [
    { account: debit, debit: amount },
    { account: credit, credit: amount },
  ],
});
const params = { accounts, showZero: false, precision: 3, openingById: new Map([['bank', { debit: 411952700 }]]) };
const report = (journals, options = {}) => ({
  ...buildJournalCashFlow({ ...params, journals, ...options }),
  startDate: '2026-11-01',
  endDate: '2026-11-04',
});
const demo = [
  entry('receipt', 'bank', 'ar', 1110000),
  entry('payment', 'expense', 'bank', 3600000),
  entry('fixed', 'asset', 'bank', 12500000),
  entry('finance', 'bank', 'debt', 25000000),
  entry('repay', 'debt', 'bank', 5000000),
  entry('credit', 'asset', 'ap', 12600000),
  entry('internal', 'cash', 'bank', 1000),
];

test.each(['direct', 'indirect'])(
  'November example reconciles both methods, separates gross bank activity and noncash journals (%s)',
  (method) => {
    const result = report(demo, { method });
    expect(result.summary).toEqual({
      opening: 411952700,
      cashIn: 26110000,
      cashOut: 21100000,
      change: 5010000,
      closing: 416962700,
      cashJournalCount: 5,
    });
    expect(result.reconciliation).toMatchObject({
      directOperating: -2490000,
      indirectOperating: -2490000,
      directClosing: 416962700,
      indirectClosing: 416962700,
      matched: true,
    });
    expect(result.cashAccountTotals).toMatchObject({ cashIn: 26111000, cashOut: -21101000, closing: 416962700 });
    expect(result.nonCashTransactions).toHaveLength(1);
    expect(result.nonCashTransactions[0]).toMatchObject({ journalId: 'credit', amount: 12600000 });
    expect(result.financing.groups.map((group) => group.amount)).toEqual([25000000, -5000000]);
  }
);

test('yearly columns include the empty year, totals use raw movements and the last closing', () => {
  const journals = [entry('first', 'bank', 'ar', 0.0004, '2024-12-31'), entry('last', 'bank', 'ar', 0.0004)];
  const result = report(journals);
  result.years = buildPeriodColumns({ ...params, journals }, '2024-12-25', '2026-11-04', 'year');
  const table = buildTable(result);
  expect(table.columns.map((col) => col.label)).toEqual(['2024', '2025', '2026', 'Total']);
  expect(table.rows.find((row) => row.key === 'netChange').values).toEqual([0, 0, 0, 0.001]);
  expect(table.rows.find((row) => row.key === 'closing').values).toEqual([
    411952700, 411952700, 411952700.001, 411952700.001,
  ]);
});
test('two periods align groups and accounts, use absolute negative base and leave undefined percentages blank', async () => {
  const options = { detail: 'detailed', includeTransactions: false };
  const result = report(
    [entry('a', 'expense', 'bank', 30), entry('b', 'bank', 'ipl', 10), entry('c', 'bank', 'water', 3)],
    options
  );
  result.compare = {
    ...report([entry('d', 'expense', 'bank', 10), entry('e', 'bank', 'debt', 40)], options),
    startDate: '2026-10-01',
    endDate: '2026-10-04',
  };
  const { columns, rows } = buildTable(result);
  expect(columns.map((col) => col.key)).toEqual(['current', 'compare', 'change', 'changePercent']);
  expect(rows.find((row) => row.key === 'operatingPayments').values).toEqual([-30, -10, -20, -200]);
  expect(rows.find((row) => row.key === 'customerReceipts').values).toEqual([13, 0, 13, null]);
  expect(rows.find((row) => row.key === 'acquisitionReceipts').values).toEqual([0, 40, -40, -100]);
  expect(rows.filter((row) => row.parent === 'customerReceipts').map((row) => row.values[0])).toEqual([10, 3]);
  expect(toHtml(result)).toContain('-200%');
  expect(await toCsv(result)).toContain(',-200%');
  const wb = XLSX.read(toXlsx(result), { type: 'buffer', cellNF: true });
  expect(wb.SheetNames).toEqual(['Arus kas', 'Saldo per rekening', 'Rekonsiliasi']);
  const percent = Object.values(wb.Sheets['Arus kas']).find((cell) => cell.z === '0%' && cell.v === -2);
  expect(percent).toBeDefined();
});
test('optional attachments are independent of the account layout in every format', async () => {
  const result = {
    ...report(demo, { includeTransactions: true }),
    includeAccounts: false,
    includeReconciliation: false,
    includeNonCash: true,
  };
  expect(XLSX.read(toXlsx(result), { type: 'buffer' }).SheetNames).toEqual([
    'Arus kas',
    'Transaksi nonkas',
    'Rincian Jurnal',
  ]);
  [await toCsv(result), toHtml(result)].forEach((output) => {
    expect(output).toContain('Transaksi nonkas');
    expect(output).toContain('Rincian Jurnal');
    expect(output).not.toContain('Rekonsiliasi');
    expect(output).not.toContain('Saldo per rekening');
  });
  expect(detailRows(result, { lineKey: 'customerReceipts', accountId: 'ar' })).toHaveLength(1);
});
test('site override wins over source purpose for one direction, blank fields use automatic mapping', () => {
  const mappings = [{ account: 'ap', outflow: 'employeePayments', inflow: null }];
  expect(resolveMappings(accounts, mappings).get('ap')).toMatchObject({
    role: 'regular',
    inflow: 'supplierRefunds',
    outflow: 'employeePayments',
  });
  const result = report(
    [{ ...entry('pay', 'ap', 'bank', 40), purposes: [{ counterpart: 'ap', account: 'asset', amount: 40 }] }],
    { mappings }
  );
  expect(result.operating.groups[0]).toMatchObject({ key: 'employeePayments', amount: -40 });
  expect(result.investing.total).toBe(0);
});
test('seeded vendor, rent, deposit and accrual codes are distinguished from the alternate COA', () => {
  expect(defaultMapping(acc('vendor', 'AP', '2-20001', 'Hutang Vendor Lift')).outflow).toBe('lift');
  expect(defaultMapping(acc('rent', 'KLL', '2-30001', 'Pendapatan DDM Sewa')).inflow).toBe('rent');
  expect(defaultMapping(acc('deposit', 'KLL', '2-40001', 'Deposit Fit Out')).inflow).toBe('fitOutDeposits');
  expect(defaultMapping(acc('pln', 'KLL', '2-10001', 'Biaya YMH Dibayar Listrik')).outflow).toBe('electricityPayments');
  expect(defaultMapping(acc('stock', 'BLN', '8-10001', 'Penyesuaian Persediaan')).outflow).not.toBe('interestPaid');
});

test('default cash flow roles identify clearing and transit accounts for receipt lookup filtering', () => {
  expect(defaultMapping(acc('clearing', 'KB', '1-10005', 'Akun Kliring')).role).toBe('clearing');
  expect(defaultMapping(acc('transit', 'KB', '1-10099', 'Ayat Silang Bank')).role).toBe('transit');
  expect(
    resolveMappings([acc('transit', 'KB', '1-10099', 'Ayat Silang Bank')], [{ account: 'transit', role: 'regular' }]).get(
      'transit'
    ).role
  ).toBe('regular');
});

test('indirect subtotals separate adjustments, working capital, tax and paid interest', () => {
  const result = report(demo, { method: 'indirect' });
  expect(result.operating).toMatchObject({ beforeWorkingCapital: -3600000, generated: -2490000 });
  expect(
    buildTable(result)
      .rows.filter((row) => row.kind === 'subtotal')
      .map((row) => row.key)
  ).toEqual(['beforeWorkingCapital', 'generated', 'operating', 'investing', 'financing', 'netChange']);
});

test('a mixed journal counts once and account allocations are based on raw totals', () => {
  const mixed = {
    _id: 'mixed',
    transactionDetail: [
      { account: 'bank', debit: 12 },
      { account: 'bank', credit: 4 },
      { account: 'ipl', credit: 7 },
      { account: 'water', credit: 5 },
      { account: 'expense', debit: 4 },
    ],
  };
  const result = report([mixed], { detail: 'detailed' });
  expect(result.summary).toMatchObject({ cashIn: 12, cashOut: 4, cashJournalCount: 1 });
  expect(detailRows(result, { lineKey: 'customerReceipts' }).map((item) => item.amount)).toEqual([7, 5]);
  expect(detailRows(result, { lineKey: 'customerReceipts', accountId: 'water' })).toHaveLength(1);
});

test('changes and subtotals use unrounded values even when both periods display the same number', () => {
  const result = report([entry('a', 'bank', 'ipl', 1.0004)]);
  result.compare = report([entry('b', 'bank', 'ipl', 0.9996)]);
  const { rows } = buildTable(result);
  expect(rows.find((row) => row.key === 'customerReceipts').values).toEqual([1, 1, 0.001, 0]);
  expect(rows.find((row) => row.key === 'operating').values).toEqual([1, 1, 0.001, 0]);
  expect(JSON.stringify(result)).not.toContain('1.0004');
});

test('PDF combines profile identity and repeating headers with comparisons, attachments and site precision', async () => {
  const result = report([entry('receipt', 'bank', 'ar', 1.234)], {
    detail: 'detailed',
    includeTransactions: true,
    includeNonCash: true,
  });
  result.includeNonCash = true;
  result.compare = report([entry('previous', 'bank', 'ar', 0.123)]);
  const company = { name: 'PT <Contoh>', address: 'Jl. Contoh 1' };
  await toPdf(result, company);
  const [html, options] = htmlToPdf.mock.calls.at(-1);
  expect(html).toContain('PT &lt;Contoh&gt;');
  expect(html).toContain(company.address);
  expect(html).toContain('Perubahan');
  expect(html).toContain('1,234');
  ['Saldo per rekening', 'Rekonsiliasi', 'Transaksi nonkas', 'Rincian Jurnal'].forEach((title) =>
    expect(html).toContain(title)
  );
  expect(options).toMatchObject({ landscape: true, margin: { top: '60mm' } });
  expect(options.headerTemplate).toContain(company.address);
  expect(options.footerTemplate).toContain('pageNumber');
});
