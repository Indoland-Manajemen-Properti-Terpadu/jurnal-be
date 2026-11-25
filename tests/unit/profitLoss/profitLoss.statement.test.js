/**
 * Income statement of PRO-131: sections of §3.2, income tax of §3.3, totals of §4.1 and the rows the screen and the
 * exports share (§5.4 / §5.6).
 */
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const XLSX = require('xlsx');

const {
  buildProfitLoss,
  buildStatement,
  buildStatementRows,
  periodLabel,
  sectionOf,
  STATEMENT_ROW,
} = require('../../../src/modules/profitLoss/profitLoss.calc');
const exporter = require('../../../src/modules/profitLoss/profitLoss.export');

const cat = (categoryID, isDebit, name) => ({ categoryID, isDebit, name: name || categoryID });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const map = (obj) => new Map(Object.entries(obj));

const accounts = [
  acc('rev', '4-10001', cat('PDP', false, 'Pendapatan')),
  acc('disc', '4-30000', cat('PDP', false, 'Pendapatan'), { isContra: true }),
  acc('cogs', '5-10005', cat('HPP', true, 'Harga Pokok Penjualan')),
  acc('opex', '6-10000', cat('BOP', true, 'Beban')),
  acc('otherIn', '7-10001', cat('PLN', false, 'Pendapatan Lainnya')),
  acc('otherOut', '8-10001', cat('BLN', true, 'Beban Lainnya')),
  acc('final', '8-20004', cat('BLN', true, 'Beban Lainnya')),
  acc('current', '8-20002', cat('BLN', true, 'Beban Lainnya')),
  acc('deferred', '8-20003', cat('BLN', true, 'Beban Lainnya')),
];
const totalsById = map({
  rev: { debit: 0, credit: 2000 },
  disc: { debit: 100, credit: 0 },
  cogs: { debit: 700, credit: 0 },
  opex: { debit: 500, credit: 0 },
  otherIn: { debit: 0, credit: 50 },
  otherOut: { debit: 30, credit: 0 },
  final: { debit: 20, credit: 0 },
  current: { debit: 120, credit: 0 },
  deferred: { debit: 10, credit: 0 },
});
const statementOf = (totals = totalsById, precision = 2) =>
  buildStatement({ ...buildProfitLoss({ accounts, totalsById: totals }), precision });

describe('income statement sections', () => {
  test('current and deferred income tax leave the other expenses, final income tax stays', () => {
    expect(sectionOf(acc('a', '8-20002', cat('BLN', true)))).toBe('tax');
    expect(sectionOf(acc('b', '8-20003', cat('BLN', true)))).toBe('tax');
    expect(sectionOf(acc('c', '8-20004', cat('BLN', true)))).toBe('otherExpense');
    expect(sectionOf(acc('d', '8-10001', cat('BLN', true)))).toBe('otherExpense');
  });

  test('the configured account numbers decide the income tax section', () => {
    expect(sectionOf(acc('e', '8-30001', cat('BLN', true)), ['8-30001'])).toBe('tax');
    expect(sectionOf(acc('f', '8-20002', cat('BLN', true)), ['8-30001'])).toBe('otherExpense');
  });

  test('the sections hold the accounts with the balance as it is shown', () => {
    const { sections } = statementOf();
    expect(sections.map((s) => s.key)).toEqual(['pendapatan', 'hpp', 'beban', 'lainMasuk', 'lainKeluar', 'pajak']);
    const revenue = sections.find((s) => s.key === 'pendapatan');
    // a sales discount reduces the revenue: it is shown in parentheses, so its balance is negative
    expect(revenue.accounts.map((a) => [a.code, a.balance])).toEqual([
      ['4-10001', 2000],
      ['4-30000', -100],
    ]);
    expect(revenue.total).toBe(1900);
    // the expenses are positive, the final income tax is part of the other expenses
    expect(sections.find((s) => s.key === 'lainKeluar').accounts.map((a) => a.code)).toEqual(['8-10001', '8-20004']);
    expect(sections.find((s) => s.key === 'pajak').accounts.map((a) => a.code)).toEqual(['8-20002', '8-20003']);
    expect(sections.find((s) => s.key === 'pajak').total).toBe(130);
  });

  test('the totals follow the formulas of §3.2', () => {
    const { totals } = statementOf();
    expect(totals).toEqual({
      pendapatan: 1900,
      hpp: 700,
      beban: 500,
      lain_masuk: 50,
      lain_keluar: 50,
      pajak: 130,
      laba_kotor: 1200,
      laba_operasional: 700,
      laba_sebelum_pajak: 700,
      laba_bersih: 570,
    });
  });

  test('a section without postings is sent with a total of 0, never -0', () => {
    const { sections, totals } = statementOf(new Map());
    expect(sections.every((s) => s.total === 0 && s.accounts.every((a) => Object.is(a.balance, 0)))).toBe(true);
    expect(Object.is(totals.laba_bersih, 0)).toBe(true);
  });
});

describe('statement rows', () => {
  const statement = { label: 'Nov 2026', from: '2026-11-01', to: '2026-11-30', ...statementOf() };

  test('mode rinci lists the accounts, ringkas only the totals', () => {
    const rinci = buildStatementRows({ statement });
    expect(rinci.filter((r) => r.type === STATEMENT_ROW.ACCOUNT).length).toBe(9);
    const ringkas = buildStatementRows({ statement, mode: 'ringkas' });
    expect(ringkas.some((r) => r.type === STATEMENT_ROW.ACCOUNT)).toBe(false);
    expect(ringkas.filter((r) => r.type === STATEMENT_ROW.TOTAL).length).toBe(6);
  });

  test('result rows sit after their section and the net profit closes the report', () => {
    const rows = buildStatementRows({ statement, mode: 'ringkas' });
    expect(rows.filter((r) => r.type === STATEMENT_ROW.RESULT).map((r) => r.key)).toEqual([
      'laba_kotor',
      'laba_operasional',
      'laba_sebelum_pajak',
    ]);
    const last = rows[rows.length - 1];
    expect(last.type).toBe(STATEMENT_ROW.GRAND);
    expect(last.amount).toBe(570);
  });

  test('hideZero leaves out an account that is zero in both ranges', () => {
    const zero = statementOf(map({ rev: { debit: 0, credit: 2000 } }));
    const withZero = buildStatementRows({ statement: { ...statement, ...zero }, hideZero: false });
    const hidden = buildStatementRows({ statement: { ...statement, ...zero }, hideZero: true });
    expect(withZero.filter((r) => r.type === STATEMENT_ROW.ACCOUNT).length).toBe(9);
    expect(hidden.filter((r) => r.type === STATEMENT_ROW.ACCOUNT).map((r) => r.code)).toEqual(['4-10001']);
  });

  test('a comparison range adds the change and the change in percent', () => {
    const compare = {
      label: 'Okt 2026',
      ...statementOf(map({ rev: { debit: 0, credit: 1000 }, opex: { debit: 200, credit: 0 } })),
    };
    const rows = buildStatementRows({ statement, compare, hideZero: true });
    const revenue = rows.find((r) => r.code === '4-10001');
    expect([revenue.amount, revenue.compare, revenue.change, revenue.percent]).toEqual([2000, 1000, 1000, 1]);
    // an account with postings in one range only is shown in both
    const discount = rows.find((r) => r.code === '4-30000');
    expect([discount.amount, discount.compare, discount.change]).toEqual([-100, 0, -100]);
    expect(discount.percent).toBeNull();
  });
});

describe('period label', () => {
  test('a full month, a full year, a range inside a month and a free range', () => {
    expect(periodLabel('2026-11-01', '2026-11-30')).toBe('Nov 2026');
    expect(periodLabel('2026-02-01', '2026-02-28')).toBe('Feb 2026');
    expect(periodLabel('2026-01-01', '2026-12-31')).toBe('2026');
    expect(periodLabel('2026-11-01', '2026-11-04')).toBe('1–4 Nov 2026');
    expect(periodLabel('2026-11-01', '2026-12-04')).toBe('1 Nov 2026 s.d. 4 Des 2026');
  });
});

describe('exports', () => {
  const report = {
    precision: 2,
    companyName: 'PT Contoh',
    statement: {
      current: {
        from: '2026-11-01',
        to: '2026-11-04',
        label: '1–4 Nov 2026',
        ...statementOf(),
        journal_count: 15,
        modules: { Penjualan: 7, Pembelian: 6, Gudang: 2 },
      },
      compare: null,
    },
  };

  test('amounts are shown without Rp, negative in parentheses and zero as a dash', () => {
    expect(exporter.display(1878378, 2)).toBe('1.878.378,00');
    expect(exporter.display(-91000, 2)).toBe('(91.000,00)');
    expect(exporter.display(0, 2)).toBe('–');
    expect(exporter.displayPercent(null)).toBe('');
    expect(exporter.displayPercent(-0.083)).toBe('(8,3%)');
  });

  test('a site that wants a minus sign gets -91.000,00 and -8,3% instead of parentheses', () => {
    expect(exporter.display(-91000, 2, 'minus')).toBe('-91.000,00');
    expect(exporter.display(-91000, 2, 'parentheses')).toBe('(91.000,00)');
    // an unknown or missing format falls back to parentheses
    expect(exporter.display(-91000, 2)).toBe('(91.000,00)');
    expect(exporter.display(-0.001, 2, 'minus')).toBe('–');
    expect(exporter.displayPercent(-0.083, 'minus')).toBe('-8,3%');
    expect(exporter.displayPercent(0.125, 'minus')).toBe('12,5%');
  });

  test('the PDF and the Excel file follow the format of the report', () => {
    const minus = { ...report, negativeFormat: 'minus' };
    const html = exporter.toHtml(minus);
    // the loss of the gross profit in the fixture is shown with a sign, not in parentheses
    expect(exporter.toHtml(report)).toMatch(/\(\d[\d.]*,\d\d\)/);
    expect(html).not.toMatch(/\(\d[\d.]*,\d\d\)/);
    expect(html).toMatch(/-\d[\d.]*,\d\d/);
    expect(html).toContain('Angka bertanda minus berarti berlawanan');
    expect(exporter.toHtml(report)).toContain('Angka dalam kurung berarti berlawanan');
    const read = (buffer) => XLSX.read(buffer, { type: 'buffer', cellNF: true }).Sheets['Laba Rugi'];
    const z = (ws) =>
      Object.keys(ws)
        .filter((k) => k[0] !== '!' && ws[k].t === 'n')
        .map((k) => ws[k].z);
    expect(z(read(exporter.toXlsx(minus)))).toContain('#,##0.00;[Red]-#,##0.00;"-"');
    expect(z(read(exporter.toXlsx(report)))).toContain('#,##0.00;[Red](#,##0.00);"-"');
  });

  test('the file is named after the range and carries the heading and the footnote', async () => {
    expect(exporter.fileName(report, 'pdf')).toBe('laba-rugi-2026-11-01_2026-11-04.pdf');
    const html = exporter.toHtml(report);
    expect(html).toContain('PT Contoh');
    expect(html).toContain('Laba Rugi');
    expect(html).toContain('1 Nov 2026 s.d. 4 Nov 2026');
    expect(html).toContain('Dihitung dari 15 jurnal antara 1 Nov 2026 dan 4 Nov 2026.');
    expect(html).toContain('Laba bersih setelah pajak');
    const csv = await exporter.toCsv(report);
    expect(csv).toContain('Kode,Akun,1–4 Nov 2026');
    expect(csv).toContain('Total beban pajak penghasilan,130.00');
  });

  test('a comparison adds the columns of the comparison, the change and the percent', () => {
    const compare = {
      from: '2026-10-01',
      to: '2026-10-31',
      label: 'Okt 2026',
      ...statementOf(map({ rev: { debit: 0, credit: 1000 } })),
      journal_count: 4,
      modules: { Penjualan: 4 },
    };
    const html = exporter.toHtml({ ...report, statement: { ...report.statement, compare } });
    expect(html).toContain('Okt 2026');
    expect(html).toContain('Perubahan');
    expect(html).toContain('dibandingkan 1 Okt 2026 s.d. 31 Okt 2026');
  });
});
