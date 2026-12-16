const ExcelJS = require('exceljs');

// Jest 26 cannot load puppeteer-core; the PDF is the HTML tested here
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const {
  sortLines,
  toReportJournal,
  buildModuleCounts,
  buildSummary,
  generalJournalSort,
  stableJournalSort,
} = require('../../../src/modules/journal/journal.general');
const generalExport = require('../../../src/modules/journal/journal.generalExport');
const { getModule, getModuleFilter, MODULE_KEYS } = require('../../../src/modules/journal/journal.source');
const { buildJournalListFilter } = require('../../../src/modules/journal/journal.filter');

const line = (accountNumber, name, debit, credit, description = '') => ({
  account: { id: `id-${accountNumber}`, accountNumber, name },
  description,
  debit,
  credit,
});
const journal = (extra = {}) => ({
  id: 'j1',
  transactionNumber: 17051,
  transactionDate: new Date(2026, 10, 2),
  status: 'ACTIVE',
  sourceType: 'SALE',
  notes: 'Faktur 0124123124',
  transactionDetail: [
    line('4-10002', 'Pend. Listrik', 0, 198000, 'Pendapatan diakui'),
    line('1-10104', 'Piutang Listrik', 176378, 0, 'Tagihan ke pelanggan'),
    line('4-30000', 'Diskon Penjualan', 21622, 0, 'Diskon yang diberikan'),
  ],
  ...extra,
});

describe('sortLines', () => {
  test('debit lines first, then credit lines, each in their own order', () => {
    const sorted = sortLines(journal().transactionDetail);
    expect(sorted.map((l) => l.account.accountNumber)).toEqual(['1-10104', '4-30000', '4-10002']);
  });
});

describe('generalJournalSort', () => {
  test('adds a unique tie breaker so pagination stays stable when legacy journal numbers repeat', () => {
    expect(generalJournalSort('asc')).toBe('transactionDate:asc,transactionNumber:asc,_id:asc');
    expect(generalJournalSort('desc')).toBe('transactionDate:desc,transactionNumber:desc,_id:desc');
  });
});

test('journal list pagination always has a unique sort when FE sends one field', () => {
  expect(stableJournalSort('transactionDate:desc')).toBe('transactionDate:desc,transactionNumber:desc,_id:desc');
  expect(stableJournalSort('createdAt:asc')).toBe('createdAt:asc,transactionNumber:asc,_id:asc');
  expect(stableJournalSort('transactionDate:desc,transactionNumber:asc')).toBe(
    'transactionDate:desc,transactionNumber:asc,_id:desc'
  );
});

describe('toReportJournal', () => {
  test('lines, totals and module', () => {
    const row = toReportJournal(journal(), 2);
    expect(row).toMatchObject({
      transactionNumber: 17051,
      description: 'Faktur 0124123124',
      module: 'sale',
      moduleLabel: 'Penjualan',
      totalDebit: 198000,
      totalCredit: 198000,
    });
    expect(row.lines[0]).toMatchObject({ account: { accountNumber: '1-10104' }, debit: 176378, credit: 0 });
  });

  test('the total of a journal adds up the raw amounts and rounds at the end', () => {
    const row = toReportJournal(
      journal({ transactionDetail: [line('1', 'a', 0.4, 0), line('2', 'b', 0.4, 0), line('3', 'c', 0, 0.8)] }),
      0
    );
    expect(row.lines.map((l) => l.debit)).toEqual([0, 0, 0]);
    expect(row.totalDebit).toBe(1);
    expect(row.totalCredit).toBe(1);
  });

  test('manual journal', () => {
    expect(toReportJournal(journal({ sourceType: null }), 2)).toMatchObject({ module: 'manual', moduleLabel: 'Manual' });
  });
});

describe('modules', () => {
  test.each([
    [null, 'manual'],
    ['SALE', 'sale'],
    ['SALE_PAYMENT', 'sale'],
    ['SALE_RETURN', 'sale'],
    ['PURCHASE_RECEIPT', 'purchase'],
    ['PURCHASE_BILL', 'purchase'],
    ['STOCK_OPNAME', 'stock'],
    ['ASSET_DEPRECIATION', 'asset'],
    ['PETTY_CASH_FUNDING', 'petty_cash'],
    ['BANK_RECONCILIATION', 'bank_reconciliation'],
    ['OPENING_BALANCE', 'opening_balance'],
    ['PERIOD_CLOSING', 'period_closing'],
    ['FOO', 'other'],
  ])('%s -> %s', (sourceType, key) => {
    expect(getModule(sourceType).key).toBe(key);
  });

  test('a prefix must be a whole word: SALESMAN is not a sale', () => {
    expect(getModule('SALESMAN').key).toBe('other');
  });

  test('every key has a Mongo condition and the pattern matches its source types', () => {
    MODULE_KEYS.forEach((key) => expect(getModuleFilter(key)).not.toBeNull());
    expect(getModuleFilter('nope')).toBeNull();
    const sale = new RegExp(getModuleFilter('sale').sourceType.$regex);
    expect(['SALE', 'SALE_PAYMENT'].every((v) => sale.test(v))).toBe(true);
    expect(['SALESMAN', 'PURCHASE_BILL'].some((v) => sale.test(v))).toBe(false);
    expect(getModuleFilter('manual')).toEqual({
      $and: [{ $or: [{ sourceType: null }, { sourceType: '' }] }, { transactionType: { $ne: 'OPENING_BALANCE' } }],
    });
  });

  test('the journal filter combines the modules with or', () => {
    const filter = buildJournalListFilter({ site: 's', modules: ['sale', 'stock'] });
    expect(filter.$and).toHaveLength(1);
    expect(filter.$and[0].$or).toHaveLength(2);
    expect(buildJournalListFilter({ site: 's' }).$and).toBeUndefined();
    expect(buildJournalListFilter({ site: 's', modules: ['nope'] }).$and).toBeUndefined();
  });

  test('a search for #17050 finds the journal number', () => {
    const filter = buildJournalListFilter({ site: 's', search: '#17050' });
    expect(filter.$and[0].$or).toContainEqual({ transactionNumber: 17050 });
  });

  test('module counts', () => {
    const counts = buildModuleCounts([
      { _id: 'SALE', count: 4 },
      { _id: 'SALE_PAYMENT', count: 3 },
      { _id: 'PURCHASE_BILL', count: 6 },
      { _id: 'STOCK_OPNAME', count: 2 },
      { _id: null, count: 1 },
      { _id: 'WEIRD', count: 1 },
    ]);
    expect(counts.map((c) => [c.key, c.count])).toEqual([
      ['sale', 7],
      ['purchase', 6],
      ['stock', 2],
      ['manual', 1],
      ['other', 1],
    ]);
    expect(counts[0].label).toBe('Penjualan');
  });
});

describe('buildSummary', () => {
  test('balanced when debit equals credit at the precision', () => {
    expect(buildSummary({ journalCount: 15, debit: 38661800, credit: 38661800 }, 2)).toEqual({
      journalCount: 15,
      totalDebit: 38661800,
      totalCredit: 38661800,
      difference: 0,
      balanced: true,
    });
    expect(buildSummary({ journalCount: 1, debit: 10.004, credit: 10 }, 2).balanced).toBe(true);
    expect(buildSummary({ journalCount: 1, debit: 10.01, credit: 10 }, 2)).toMatchObject({
      balanced: false,
      difference: 0.01,
    });
  });
});

describe('export', () => {
  const report = {
    startDate: '2026-11-01',
    endDate: '2026-11-04',
    precision: 2,
    summary: { journalCount: 2, totalDebit: 398000, totalCredit: 398000, difference: 0, balanced: true },
    results: [
      toReportJournal(journal(), 2),
      toReportJournal(journal({ id: 'j2', transactionNumber: 17052, notes: '=HYPERLINK("x")', sourceType: null }), 2),
    ],
  };

  test('rows follow the screen: journal, lines, total of the journal, grand total', () => {
    const types = generalExport.buildRows(report).map((r) => r.type);
    expect(types).toEqual(['journal', 'line', 'line', 'line', 'total', 'journal', 'line', 'line', 'line', 'total', 'grand']);
    const rows = generalExport.buildRows(report);
    expect(rows[0]).toMatchObject({ date: '2 Nov 2026', number: '#17051', label: 'Faktur 0124123124', sub: 'Penjualan' });
    expect(rows[4]).toMatchObject({ label: 'Total jurnal #17051', debit: 198000, credit: 198000 });
    expect(rows[rows.length - 1]).toMatchObject({ label: 'Total 2 jurnal', debit: 398000 });
  });

  test('html escapes text and shows the period', () => {
    const html = generalExport.toHtml(
      { ...report, results: [toReportJournal(journal({ notes: '<b>x</b>' }), 2)] },
      'Demo Site'
    );
    expect(html).toContain('1 Nov 2026 s.d. 4 Nov 2026');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('Jurnal Umum');
  });

  test('csv rows: one per line, plain numbers, formulas neutralised', () => {
    const rows = generalExport.buildCsvRows(report);
    expect(rows[4]).toEqual(generalExport.CSV_HEADER);
    expect(rows).toHaveLength(14);
    expect(rows[5].slice(0, 2)).toEqual(['2026-11-02', '17051']);
    expect(rows[5][8]).toBe(176378);
    expect(rows[8][3]).toContain('HYPERLINK("x")');
  });

  test('xlsx has the journals, totals and the precision format', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generalExport.toXlsx({ ...report, precision: 0 }, 'Demo Site'));
    const ws = wb.getWorksheet('Jurnal Umum');
    expect(ws.getCell('A1').value).toBe('Demo Site');
    expect(ws.getCell('A5').value).toBe('Tanggal');
    expect(ws.getCell('B6').value).toBe('#17051');
    expect(ws.getCell('E7').numFmt).toBe('#,##0;-#,##0;"–"');
    expect(ws.getCell('E7').value).toBe(176378);
  });
});
