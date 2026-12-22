jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('pdf')) }));
const ExcelJS = require('exceljs');
const exporter = require('../../../src/modules/agingReport/agingReport.export');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

test.each([0, 4])(
  'exports honor precision %s, preserve negative amounts and produce a numeric appendix',
  async (precision) => {
    const report = agingReportFixture('payable', precision);
    const html = exporter.toHtml(report, 'PT A <script>');
    expect(html).toContain('PT A &lt;script&gt;');
    expect(html).toContain('Rincian per faktur');
    expect(html).toContain(precision === 4 ? '(1.500,1234)' : '(1.500)');
    expect(html).toContain('Hutang retensi');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await exporter.toXlsx(report, 'PT Sample'));
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Ringkasan', 'Rincian']);
    const summary = workbook.worksheets[0];
    expect(summary.getCell('A1').value).toBe('Perusahaan');
    expect(summary.getCell('B1').value).toBe('PT Sample');
    expect(summary.getCell('B8').value).toBe(report.rows[0].current);
    expect(summary.getCell(`G${8 + report.rows.length}`).value).toBe(report.totals.total);
    expect(summary.getCell(`G${9 + report.rows.length}`).value).toBeCloseTo(1);
    expect(summary.getColumn(1).values).toContain('Hutang retensi (tidak termasuk umur)');
    const detail = workbook.worksheets[1];
    expect(detail.getCell('A8').value).toBe(report.rows[0].name);
    expect(detail.getCell('B9').type).toBe(ExcelJS.ValueType.Date);
    expect(detail.getCell('C9').type).toBe(ExcelJS.ValueType.Date);
    expect(detail.getCell('I9').type).toBe(ExcelJS.ValueType.Number);
    expect(detail.getCell('I9').numFmt).toBe(
      precision === 4 ? '#,##0.0000;[Red](#,##0.0000);"-"' : '#,##0;[Red](#,##0);"-"'
    );
    const csv = exporter.toCsv(report, { name: 'PT Sample', address: 'Jakarta' });
    expect(csv.indexOf('"Ringkasan"')).toBeLessThan(csv.indexOf('"Rincian"'));
    expect(csv).toContain('"Jakarta"');
    expect(csv).toContain(String(report.invoices[2].remainingAmount));
  }
);
test('PDF uses landscape and native table pagination so the appendix is not dropped by portrait report pagination', async () => {
  await exporter.toPdf(agingReportFixture(), 'PT Sample');
  expect(htmlToPdf).toHaveBeenCalledWith(
    expect.stringContaining('Rincian per faktur'),
    expect.objectContaining({ landscape: true, continuationHeader: null })
  );
});
test('exports show reconciliation without internal journal warnings', async () => {
  const report = agingReportFixture();
  report.warnings = [
    {
      code: 'MISSING_INVOICE_CONTROL_POSTING',
      message: 'Jurnal faktur tidak memiliki posting akun kontrol yang valid; periksa mapping dokumen.',
    },
  ];
  expect(exporter.toHtml(report, 'Demo Site')).toContain('Cek buku besar seluruh site');
  expect(exporter.toHtml(report, 'Demo Site')).not.toContain(report.warnings[0].message);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exporter.toXlsx(report, 'Demo Site'));
  expect(workbook.getWorksheet('Ringkasan').getColumn(1).values).toContain('Saldo buku besar');
  expect(workbook.getWorksheet('Ringkasan').getColumn(1).values).not.toContain(report.warnings[0].message);
  const csv = exporter.toCsv(report, 'Demo Site');
  expect(csv).toContain('Saldo buku besar');
  expect(csv).not.toContain(report.warnings[0].message);
  expect(report.warnings).toHaveLength(1);
});
test('CSV protects formula text but keeps numeric negative balances', () => {
  const report = agingReportFixture();
  report.rows[0].name = '=HYPERLINK("bad")';
  report.rows[0].invoices[0].transactionNumber = '0000123';
  expect(exporter.toCsv(report)).toContain("'=HYPERLINK");
  expect(exporter.toCsv(report)).toContain("'0000123");
  expect(exporter.toCsv(report)).toContain('"-1500.1234"');
  expect(exporter.fileName(report, 'csv')).toBe('umur-piutang-2026-09-30.csv');
});

test('Excel preserves an invoice number with leading zero as text', async () => {
  const report = agingReportFixture('receivable', 2, 1);
  report.rows[0].invoices[0].transactionNumber = '0000123';
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exporter.toXlsx(report, 'Demo Site'));
  const invoice = workbook.getWorksheet('Rincian').getCell('A9');
  expect(invoice.value).toBe('0000123');
  expect(invoice.type).toBe(ExcelJS.ValueType.String);
  expect(invoice.numFmt).toBe('@');
  expect(workbook.getWorksheet('Ringkasan').getCell('B8').value).toBe(report.totals.current);
});

test('empty report keeps headers and reconciliation in both tabular formats', async () => {
  const report = agingReportFixture('receivable', 2, 0);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exporter.toXlsx(report, { name: 'Demo Site' }));
  expect(workbook.getWorksheet('Ringkasan').getCell('G8').value).toBe(0);
  expect(workbook.getWorksheet('Rincian').getCell('A7').value).toBe('No. faktur');
  const csv = exporter.toCsv(report, { name: 'Demo Site' });
  expect(csv).toContain('"Ringkasan"');
  expect(csv).toContain('"Rincian"');
  expect(csv).toContain('"Saldo buku besar","0"');
});
