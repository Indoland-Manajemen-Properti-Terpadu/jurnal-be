jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-test')) }));
jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({ getCompanyForDocuments: jest.fn() }));
const { getCompanyForDocuments } = require('../../../src/modules/companyProfile/companyProfile.service');
const { getReportCompany } = require('../../../src/utils/reportCompany');
const { reportPdfHeaderHtml, reportPdfOptions } = require('../../../src/utils/reportPdfLayout');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');
const cash = require('../../../src/modules/cashFlow/cashFlow.export');
const budget = require('../../../src/modules/budget/budget.export');
const journal = require('../../../src/modules/journal/journal.export');
const equity = require('../../../src/modules/equityChange/equityChange.export');

const logo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const company = { name: 'Company Profile', address: 'Jl. Example, Jakarta 12345', logo };
test('uses escaped profile identity, embedded logo and report title, with numbered footer', () => {
  const html = reportPdfHeaderHtml({ ...company, name: '<Company & Co>' }, 'Laba Rugi', '1–15 Des 2026');
  expect(html).toContain(logo);
  expect(html).toContain('&lt;Company &amp; Co&gt;');
  expect(html).toContain(company.address);
  expect(html).not.toContain('[object Object]');
  expect(reportPdfOptions(company, 'Laba Rugi', 'Des').footerTemplate).toContain('pageNumber');
  expect(reportPdfOptions(company, 'Laba Rugi', 'Des').footerTemplate).toContain('Laba Rugi');
  expect(reportPdfHeaderHtml({ ...company, logo: 'https://untrusted.invalid/picture' }, 'Neraca', 'Des')).not.toContain(
    '<img'
  );
});
test('loads fresh profile data for every export and supports a missing logo', async () => {
  getCompanyForDocuments
    .mockResolvedValueOnce(company)
    .mockResolvedValueOnce({ name: 'Updated Profile', address: 'Updated address', logo: null });
  expect(await getReportCompany({ id: 'site-1', name: 'Old Site' })).toMatchObject(company);
  const next = await getReportCompany({ id: 'site-1', name: 'Old Site' });
  expect(reportPdfHeaderHtml(next, 'Neraca', 'Des')).toContain('Updated address');
  expect(reportPdfHeaderHtml(next, 'Neraca', 'Des')).not.toContain('<img');
  expect(getCompanyForDocuments).toHaveBeenCalledTimes(2);
});
test('cash flow and budget PDFs use the same profile header and footer', async () => {
  const report = {
    startDate: '2026-12-01',
    endDate: '2026-12-15',
    precision: 2,
    operating: { netProfit: 0, lines: [], total: 0 },
    investing: { lines: [], total: 0 },
    financing: { lines: [], total: 0 },
    netChange: 0,
    opening: 0,
    closing: 0,
  };
  await cash.toPdf(report, company);
  expect(htmlToPdf.mock.calls.at(-1)[0]).toContain(logo);
  expect(htmlToPdf.mock.calls.at(-1)[1].footerTemplate).toContain('Halaman');
  await budget.toPdf({ name: 'Laba Rugi vs Anggaran', year: 2026, precision: 2, rows: [] }, company);
  expect(htmlToPdf.mock.calls.at(-1)[0]).toContain(company.address);
  expect(htmlToPdf.mock.calls.at(-1)[1].footerTemplate).toContain('Anggaran');
});
test('equity summary uses the shared theme without changing figures', async () => {
  const report = {
    title: 'Laporan Perubahan Modal',
    lang: 'id',
    startDate: '2026-12-01',
    endDate: '2026-12-15',
    precision: 2,
    view: 'summary',
    tables: {
      summary: {
        headers: ['Uraian', 'Periode'],
        rows: [
          { label: 'Setoran modal', values: [125000] },
          { label: 'Prive / dividen', values: [-25000] },
          { label: 'Saldo akhir', values: [100000] },
        ],
      },
    },
    checks: { closing: 0 },
  };
  await equity.toPdf(report, company);
  const html = htmlToPdf.mock.calls.at(-1)[0];
  expect(html).toContain(logo);
  expect(html).toContain(company.address);
  expect(html).toContain('125.000,00');
  expect(html).toContain('(25.000,00)');
  expect(html).toContain('100.000,00');
});

test('journal list PDF uses the current company profile too', () => {
  const html = journal.buildPdfHtml([], '2026-12-01', '2026-12-15', 2, company);
  expect(html).toContain(company.address);
  expect(html).toContain(logo);
});

test('reserves space for the complete repeating company letterhead on every PDF page', () => {
  const options = reportPdfOptions(company, 'Laba Rugi', '1–15 Des 2026');
  expect(options.headerTemplate).toContain(logo);
  expect(options.headerTemplate).toContain(company.address);
  expect(options.headerTemplate).toContain('Laba Rugi');
  expect(options.headerTemplate).toContain('1–15 Des 2026');
  expect(options.margin.top).toBe('60mm');
  expect(options.continuationHeader).toBeUndefined();
});
