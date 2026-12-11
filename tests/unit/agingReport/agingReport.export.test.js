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
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Ringkasan', 'Rincian faktur']);
    const detail = workbook.worksheets[1];
    expect(detail.getCell('K6').type).toBe(ExcelJS.ValueType.Number);
    expect(detail.getCell('K6').numFmt).toBe(
      precision === 4 ? '#,##0.0000;[Red](#,##0.0000);"-"' : '#,##0;[Red](#,##0);"-"'
    );
    expect(exporter.toCsv(report)).toContain(String(report.invoices[2].remainingAmount));
  }
);
test('PDF uses landscape and native table pagination so the appendix is not dropped by portrait report pagination', async () => {
  await exporter.toPdf(agingReportFixture(), 'PT Sample');
  expect(htmlToPdf).toHaveBeenCalledWith(
    expect.stringContaining('Rincian per faktur'),
    expect.objectContaining({ landscape: true, continuationHeader: null })
  );
});
test('CSV protects formula text but keeps numeric negative balances', () => {
  const report = agingReportFixture();
  report.invoices[0].party.name = '=HYPERLINK("bad")';
  expect(exporter.toCsv(report)).toContain("'=HYPERLINK");
  expect(exporter.toCsv(report)).toContain('"-1500.1234"');
  expect(exporter.fileName(report, 'csv')).toBe('umur-piutang-2026-09-30.csv');
});
