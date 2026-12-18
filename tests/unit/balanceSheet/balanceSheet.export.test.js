const ExcelJS = require('exceljs');

// Jest 26 cannot load puppeteer-core; the PDF is the HTML tested here
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const {
  headPathResolver,
  buildPeriodLines,
  buildBalanceSheet,
} = require('../../../src/modules/balanceSheet/balanceSheet.calc');
const {
  buildRows,
  columnsOf,
  periodLabel,
  formatPercent,
  footerNote,
  ROW,
} = require('../../../src/modules/balanceSheet/balanceSheet.rows');
const exporter = require('../../../src/modules/balanceSheet/balanceSheet.export');

const categories = new Map(
  Object.entries({
    kb: { categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
    ar: { categoryID: 'AR', name: 'Akun Piutang', isDebit: true },
    ap: { categoryID: 'AP', name: 'Akun Hutang', isDebit: false },
    eku: { categoryID: 'EKU', name: 'Ekuitas', isDebit: false },
    pdp: { categoryID: 'PDP', name: 'Pendapatan', isDebit: false },
  })
);
const accounts = [
  { _id: 'head', accountNumber: '1-10000', name: 'Kas Induk', category: 'kb', subAccount: ['bank', 'bank2'] },
  { _id: 'bank', isBankAccount: true, accountNumber: '1-10001', name: 'BCA', category: 'kb', subAccount: [] },
  { _id: 'bank2', isBankAccount: true, accountNumber: '1-10002', name: 'Mandiri', category: 'kb', subAccount: [] },
  { _id: 'ar', accountNumber: '1-20000', name: 'Piutang', category: 'ar', subAccount: [] },
  { _id: 'ap', accountNumber: '2-10000', name: 'Hutang', category: 'ap', subAccount: [] },
  { _id: 'eku', accountNumber: '3-10000', name: 'Modal', category: 'eku', subAccount: [] },
  { _id: 'rev', accountNumber: '4-10000', name: 'Pendapatan', category: 'pdp', subAccount: [] },
];
const headPathOf = headPathResolver(accounts);
const period = (totals) =>
  buildPeriodLines({ accounts, categoriesById: categories, totalsById: new Map(Object.entries(totals)), headPathOf });

const october = period({
  bank: { debit: 27522.5, credit: 0 },
  bank2: { debit: 0, credit: 30000 },
  ar: { debit: 1000, credit: 0 },
  ap: { debit: 0, credit: 500 },
  eku: { debit: 0, credit: 1000 },
  rev: { debit: 0, credit: 1000.5 },
});
const september = period({ bank: { debit: 100, credit: 0 }, eku: { debit: 0, credit: 100 } });

const make = ({ compare = false, summary = false, precision = 2 } = {}) => ({
  startDate: '2026-10-01',
  endDate: '2026-10-31',
  precision,
  filters: { showZero: false, summary, compare: compare ? 'previous_period' : 'none' },
  journalCount: 49,
  comparison: compare ? { mode: 'previous_period', startDate: '2026-09-01', endDate: '2026-09-30', journalCount: 10 } : null,
  ...buildBalanceSheet({ current: october, compare: compare ? september : null, precision, summary }),
});

describe('labels', () => {
  test('period heading and columns', () => {
    expect(periodLabel(make())).toBe('1 Okt 2026 s.d. 31 Okt 2026');
    expect(periodLabel(make({ compare: true }))).toBe(
      '1 Okt 2026 s.d. 31 Okt 2026 dibandingkan 1 Sep 2026 s.d. 30 Sep 2026'
    );
    expect(columnsOf(make()).map((c) => c.title)).toEqual(['31 Okt 2026']);
    expect(columnsOf(make({ compare: true })).map((c) => c.title)).toEqual(['31 Okt 2026', '30 Sep 2026', 'Perubahan', '%']);
  });

  test('percentage has a sign', () => {
    expect(formatPercent(103.4)).toBe('+103%');
    expect(formatPercent(-202)).toBe('-202%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(null)).toBe('');
  });

  test('footer note names the journals and the overdraft', () => {
    const note = footerNote(make(), '2026-11-04');
    expect(note).toContain('Dihitung dari 49 jurnal sampai 31 Okt 2026.');
    expect(note).toContain('Cerukan Bank');
    expect(note).toContain('Diekspor 4 Nov 2026.');
  });
});

describe('buildRows', () => {
  test('sections, groups, nested head, totals', () => {
    const rows = buildRows(make());
    const labels = rows.filter((r) => r.type !== ROW.BLANK).map((r) => `${r.type}:${r.label}`);
    expect(labels).toEqual([
      'section:Aset (Aktiva)',
      'group:Aset lancar',
      'head:Kas Induk',
      'account:BCA',
      'account:Piutang',
      'total:Total aset',
      'section:Liabilitas (Kewajiban)',
      'group:Jangka pendek',
      'account:Mandiri',
      'account:Hutang',
      'total:Total liabilitas',
      'section:Ekuitas (Modal)',
      'account:Modal',
      'account:Laba Tahun Berjalan',
      'total:Total ekuitas',
      'grand:Total liabilitas + ekuitas',
      'warning:Cerukan Bank · Mandiri',
    ]);
    expect(rows.find((r) => r.label === 'BCA').depth).toBe(1);
  });

  test('summary shows categories instead of accounts', () => {
    const labels = buildRows(make({ summary: true }))
      .filter((r) => r.type === ROW.CATEGORY)
      .map((r) => r.label);
    expect(labels).toEqual(['Kas & Bank', 'Akun Piutang', 'Cerukan Bank', 'Akun Hutang', 'Ekuitas']);
  });
});

describe('exports', () => {
  test('html: brackets for negatives, dash for zero, comparison columns', () => {
    const html = exporter.toHtml(make({ compare: true }), 'Demo <Site>');
    expect(html).toContain('Demo &lt;Site&gt;');
    expect(html).toContain('dibandingkan 1 Sep 2026 s.d. 30 Sep 2026');
    expect(html).toContain('<th class="right">Perubahan</th>');
    expect(html).toContain('(');
    expect(html).toContain('+');
  });

  test('formatAmount follows the precision', () => {
    expect(exporter.formatAmount(-27522500, 2)).toBe('(27.522.500,00)');
    expect(exporter.formatAmount(0, 2)).toBe('-');
    expect(exporter.formatAmount(1234.5, 0)).toBe('1.235');
  });

  test('csv: header, plain numbers, note', async () => {
    const csv = await exporter.toCsv(make({ compare: true }));
    const lines = csv.replace('﻿', '').trim().split('\n');
    expect(lines).toContain('Kode,Akun,31 Okt 2026,30 Sep 2026,Perubahan,%');
    expect(lines.some((line) => line.startsWith('1-10001,'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('Dihitung dari 49 jurnal');
  });

  test('xlsx: styled sheet with numbers, precision format and the note', async () => {
    const buffer = await exporter.toXlsx(
      make({ compare: true, precision: 0 }),
      'Demo Site',
      new Date('2026-11-04T00:00:00')
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet('Neraca');
    expect(ws.getCell('A1').value).toBe('Demo Site');
    expect(ws.getCell('A2').value).toBe('Neraca');
    expect(ws.getCell('A5').value).toBe('Kode');
    const bca = ws.getRows(6, 30).find((row) => row.getCell(1).value === '1-10001');
    expect(bca.getCell(3).value).toBe(27523);
    expect(bca.getCell(3).numFmt).toContain('#,##0;');
    expect(bca.getCell(6).numFmt).toBe('+0%;-0%;0%');
    const notes = [];
    ws.eachRow((row) => notes.push(row.getCell(1).value));
    expect(notes[notes.length - 1]).toContain('Diekspor 4 Nov 2026.');
  });
});
