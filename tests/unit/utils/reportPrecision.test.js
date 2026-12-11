/**
 * The financial reports and their exports use the decimal precision of the general settings. Totals add up the raw
 * amounts and are rounded at the end, so they do not drift by the rounding of every row.
 */
const XLSX = require('xlsx');
const { formatSheetMoney } = require('../../../src/utils/money');

// Jest 26 cannot load puppeteer-core; the PDF is the HTML tested here
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const { buildProfitLoss, buildRows, buildStatement, ROW } = require('../../../src/modules/profitLoss/profitLoss.calc');
const profitLossExport = require('../../../src/modules/profitLoss/profitLoss.export');
const {
  buildTrialBalance,
  buildStatement: buildTbStatement,
} = require('../../../src/modules/trialBalance/trialBalance.calc');
const trialBalanceExport = require('../../../src/modules/trialBalance/trialBalance.export');
const { buildEquityChange } = require('../../../src/modules/equityChange/equityChange.calc');
const equityChangeExport = require('../../../src/modules/equityChange/equityChange.export');
const journalExport = require('../../../src/modules/journal/journal.export');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const map = (obj) => new Map(Object.entries(obj));
const readSheet = (buffer) => {
  const wb = XLSX.read(buffer, { type: 'buffer', cellNF: true });
  return wb.Sheets[wb.SheetNames[0]];
};
const numberCells = (ws) =>
  Object.keys(ws)
    .filter((ref) => ref[0] !== '!' && ws[ref].t === 'n')
    .map((ref) => ws[ref]);

describe('profit & loss', () => {
  // three revenue accounts of 0.4: each shows 0 at precision 0, their total is 1.2 → 1 (not 0 + 0 + 0)
  const accounts = [
    acc('r1', '4-10001', cat('PDP', false)),
    acc('r2', '4-10002', cat('PDP', false)),
    acc('r3', '4-10003', cat('PDP', false)),
    acc('o1', '6-10001', cat('BOP', true)),
  ];
  const totalsById = map({
    r1: { debit: 0, credit: 0.4 },
    r2: { debit: 0, credit: 0.4 },
    r3: { debit: 0, credit: 0.4 },
    o1: { debit: 1459200.5678, credit: 0 },
  });
  const report = buildProfitLoss({ accounts, totalsById, headOf: new Map() });

  test('rows are rounded to the precision, totals come from the raw balances', () => {
    const rows = buildRows({ ...report, precision: 0 });
    const accountRows = rows.filter((r) => r.type === ROW.ACCOUNT);
    expect(accountRows.slice(0, 3).map((r) => r.credit)).toEqual([0, 0, 0]);
    expect(rows.find((r) => r.type === ROW.TOTAL && r.key === 'revenue').credit).toBe(1);
    expect(accountRows[3].debit).toBe(1459201);
  });

  test('precision 4 keeps four decimals', () => {
    const rows = buildRows({ ...report, precision: 4 });
    expect(rows.find((r) => r.type === ROW.ACCOUNT && r.account.id === 'o1').debit).toBe(1459200.5678);
    expect(rows.find((r) => r.type === ROW.TOTAL && r.key === 'revenue').credit).toBe(1.2);
  });

  test('default precision is 2', () => {
    const rows = buildRows(report);
    expect(rows.find((r) => r.type === ROW.ACCOUNT && r.account.id === 'o1').debit).toBe(1459200.57);
  });

  test('exports format with the precision of the report', async () => {
    const exported = (precision) => ({
      precision,
      companyName: 'PT X',
      statement: {
        current: {
          from: '2026-01-01',
          to: '2026-01-31',
          label: 'Jan 2026',
          ...buildStatement({ ...report, precision }),
          journal_count: 4,
          modules: { Manual: 4 },
        },
        compare: null,
      },
    });
    expect(profitLossExport.toHtml(exported(4))).toContain('1.459.200,5678');
    expect(profitLossExport.toHtml(exported(0))).toContain('1.459.201');

    const ws = readSheet(profitLossExport.toXlsx(exported(4)));
    const cells = numberCells(ws);
    expect(cells.length).toBeGreaterThan(0);
    cells.forEach((cell) => expect(cell.z).toBe('#,##0.0000;[Red](#,##0.0000);"-"'));
    expect(cells.map((cell) => cell.v)).toContain(1459200.5678);

    expect(await profitLossExport.toCsv(exported(4))).toContain('1459200.5678');
  });
});

describe('trial balance', () => {
  const accounts = [
    acc('a', '1-10001', cat('KB', true)),
    acc('b', '1-10002', cat('KB', true)),
    acc('c', '1-10003', cat('KB', true)),
    acc('eq', '3-10001', cat('EKU', false)),
  ];
  const periodById = map({
    a: { debit: 0.4, credit: 0 },
    b: { debit: 0.4, credit: 0 },
    c: { debit: 0.4, credit: 0 },
    eq: { debit: 0, credit: 1.2 },
  });

  test('cells are rounded to the precision, totals are the rounded raw sum', () => {
    const result = buildTrialBalance({ accounts, openingById: new Map(), periodById, precision: 0 });
    expect(result.entries.find((e) => e.account.id === 'a').movement).toEqual({ debit: null, credit: null });
    expect(result.entries.find((e) => e.account.id === 'a').closing).toEqual({ debit: 0, credit: null });
    expect(result.totals.movement).toEqual({ debit: 1, credit: 1 });
  });

  test('export formats with the precision of the report', () => {
    const result = buildTrialBalance({ accounts, openingById: new Map(), periodById, precision: 3 });
    const statement = buildTbStatement({ accounts, openingById: new Map(), periodById, precision: 3 });
    const exported = {
      precision: 3,
      companyName: 'PT X',
      statement: { from: '2026-01-01', to: '2026-01-31', journal_count: 1, modules: {}, ...statement },
    };
    expect(result.entries.length).toBeGreaterThan(0);
    expect(trialBalanceExport.toHtml(exported)).toContain('1,200');
    numberCells(readSheet(trialBalanceExport.toXlsx(exported))).forEach((cell) => expect(cell.z).toContain('#,##0.000'));
  });
});

describe('equity change', () => {
  const accounts = [
    acc('m1', '3-10001', cat('EKU', false)),
    acc('m2', '3-10002', cat('EKU', false)),
    acc('m3', '3-10003', cat('EKU', false)),
  ];
  const openingById = map({
    m1: { debit: 0, credit: 0.4 },
    m2: { debit: 0, credit: 0.4 },
    m3: { debit: 0, credit: 0.4 },
  });

  test('accounts are rounded, totals come from the raw amounts', () => {
    const result = buildEquityChange({ accounts, openingById, periodById: new Map(), precision: 0 });
    expect(result.opening.accounts.map((a) => a.amount)).toEqual([0, 0, 0]);
    expect(result.opening.total).toBe(1);
    expect(result.closing).toBe(1);
  });

  test('export formats with the precision of the report', () => {
    const result = buildEquityChange({ accounts, openingById, periodById: new Map(), precision: 4 });
    const exported = { startDate: '2026-01-01', endDate: '2026-01-31', precision: 4, ...result };
    expect(equityChangeExport.toHtml(exported, 'PT X')).toContain('1,2000');
    numberCells(readSheet(equityChangeExport.toXlsx(exported, 'PT X'))).forEach((cell) => expect(cell.z).toBe('#,##0.0000'));
  });
});

describe('journal export', () => {
  const journals = [
    {
      transactionNumber: 'JV-001',
      transactionDate: '2026-11-01T00:00:00.000Z',
      transactionDetail: [
        { account: { accountNumber: '1-10001', name: 'Kas' }, debit: 1459200.5678, credit: 0 },
        { account: { accountNumber: '4-10001', name: 'Pendapatan' }, debit: 0, credit: 1459200.5678 },
      ],
      totalDebit: 1459200.5678,
      totalCredit: 1459200.5678,
    },
  ];

  // the debit and credit columns; the Vendor and Lokasi columns of asset journals follow them
  test('rows and PDF use the precision', () => {
    expect(journalExport.buildJournalRows(journals, 0)[0].slice(9, 11)).toEqual([1459201, 0]);
    expect(journalExport.buildCsvRows(journals, 4)[1].slice(9, 11)).toEqual([1459200.5678, 0]);
    expect(journalExport.buildPdfHtml(journals, '2026-11-01', '2026-11-30', 4)).toContain('1.459.200,5678');
    expect(journalExport.buildPdfHtml(journals, '2026-11-01', '2026-11-30')).toContain('1.459.200,57');
  });
});

describe('negative number format of the reports', () => {
  const accounts = [acc('cash', '1-10001', cat('KB', true)), acc('eq', '3-10001', cat('EKU', false))];
  // the cash account ends with a credit balance: a negative amount in the equity change and the cash flow
  const periodById = map({ cash: { debit: 0, credit: 1500 }, eq: { debit: 1500, credit: 0 } });

  test('equity change: parentheses by default, a minus sign when the site wants it', () => {
    const result = buildEquityChange({ accounts, openingById: new Map(), periodById, precision: 2 });
    const exported = (negativeFormat) => ({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      precision: 2,
      negativeFormat,
      ...result,
    });
    expect(equityChangeExport.toHtml(exported('minus'), 'PT X')).toContain('-1.500,00');
    expect(equityChangeExport.toHtml(exported('minus'), 'PT X')).not.toContain('(1.500,00)');
    expect(equityChangeExport.toHtml(exported('parentheses'), 'PT X')).toContain('(1.500,00)');
    // a report from before the setting existed (no format) keeps parentheses
    expect(equityChangeExport.toHtml(exported(undefined), 'PT X')).toContain('(1.500,00)');
    const z = (negativeFormat) =>
      numberCells(readSheet(equityChangeExport.toXlsx(exported(negativeFormat), 'PT X'))).map((c) => c.z);
    expect(z('minus')).toContain('#,##0.00;-#,##0.00');
    expect(z('parentheses')).toContain('#,##0.00;(#,##0.00)');
  });

  test('a sheet without a format keeps the plain number format', () => {
    const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet([[1, -2]]), 2);
    expect(numberCells(ws).map((c) => c.z)).toEqual(['#,##0.00', '#,##0.00']);
  });
});
