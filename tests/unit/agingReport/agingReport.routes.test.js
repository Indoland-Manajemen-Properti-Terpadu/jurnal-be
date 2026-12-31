jest.mock('../../../src/middlewares/auth', () => () => (req, res, next) => {
  if (!req.headers.authorization) return res.status(401).json({ code: 401 });
  req.site = { id: 'site-a', name: 'PT Sample' };
  req.user = {
    id: 'user-a',
    mergedPermissions:
      req.headers.authorization === 'Bearer ar-reader' ? [{ menu: { menuId: 'JP-GL-AR-AGING' }, read: true }] : [],
  };
  return next();
});
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getReport: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.today', () => ({ getReceivableSummaryReport: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.position', () => ({
  getPosition: jest.fn(),
  prepareUsualDates: jest.fn(),
}));
jest.mock('../../../src/modules/agingReport/agingReport.export.service', () => ({
  buildFile: jest.fn(),
  startExport: jest.fn(),
  getExport: jest.fn(),
  getExportFile: jest.fn(),
}));
const express = require('express');
const request = require('supertest');
const routes = require('../../../src/modules/agingReport/agingReport.routes');
const service = require('../../../src/modules/agingReport/agingReport.service');
const { getReceivableSummaryReport } = require('../../../src/modules/agingReport/agingReport.today');
const { getPosition } = require('../../../src/modules/agingReport/agingReport.position');
const exportService = require('../../../src/modules/agingReport/agingReport.export.service');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

const app = express();
app.use(express.json());
const ID = '6aeedbe5d1d37937a62029c3';
app.use('/v1/reports', routes);
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) =>
  res.status(error.statusCode || 500).json({ code: error.statusCode || 500, message: error.message })
);
beforeEach(() => {
  jest.clearAllMocks();
  service.getReport.mockResolvedValue(agingReportFixture());
  getPosition.mockResolvedValue({ ...agingReportFixture(), signatures: new Map() });
  exportService.buildFile.mockResolvedValue({ body: 'file', fileName: 'umur-piutang-2026-09-30.csv' });
});
test('reader gets envelope; defaults and trimmed search reach service', async () => {
  const response = await request(app)
    .get('/v1/reports/receivable-aging?asOf=2026-09-30&search=%20ABC%20')
    .set('Authorization', 'Bearer ar-reader');
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ code: 200, data: { precision: 4, asOf: '2026-09-30' } });
  expect(service.getReport).toHaveBeenCalledWith('site-a', 'receivable', {
    asOf: '2026-09-30',
    groupBy: 'party',
    search: 'ABC',
    untagged: false,
  });
});
test('an older page can still ask for the summary', async () => {
  getReceivableSummaryReport.mockResolvedValue({ asOf: '2026-12-30' });
  const get = (path) => request(app).get(`/v1/reports${path}`).set('Authorization', 'Bearer ar-reader');
  expect((await get('/receivable-aging?detail=summary')).body.data).toEqual({ asOf: '2026-12-30' });
  expect(getReceivableSummaryReport).toHaveBeenCalledWith('site-a', { groupBy: 'party', search: '', untagged: false });
  expect(service.getReport).not.toHaveBeenCalled();
  expect((await get('/receivable-aging?detail=other')).status).toBe(400);
});
test.each([
  '/receivable-aging',
  '/receivable-aging/overview',
  '/receivable-aging/rows',
  `/receivable-aging/invoices?groupId=${ID}`,
  `/receivable-aging/exports/${ID}`,
  `/receivable-aging/exports/${ID}/file`,
  '/receivable-aging/export/pdf',
  '/receivable-aging/export/xlsx',
  '/receivable-aging/export/csv',
  '/receivable-aging/print',
  '/payable-aging',
  '/payable-aging/export/pdf',
  '/payable-aging/export/xlsx',
  '/payable-aging/export/csv',
  '/payable-aging/print',
])('auth and RBAC protect %s', async (path) => {
  expect((await request(app).get(`/v1/reports${path}`)).status).toBe(401);
  expect((await request(app).get(`/v1/reports${path}`).set('Authorization', 'Bearer no-rights')).status).toBe(403);
  expect(service.getReport).not.toHaveBeenCalled();
  expect(getPosition).not.toHaveBeenCalled();
});
test.each(['asOf=2026-02-30', 'asOf=2999-12-31', 'groupBy=unknown', 'partyId=bad', 'other=true'])(
  'invalid query rejected: %s',
  async (query) => {
    const response = await request(app)
      .get(`/v1/reports/receivable-aging?${query}`)
      .set('Authorization', 'Bearer ar-reader');
    expect(response.status).toBe(400);
    expect(service.getReport).not.toHaveBeenCalled();
  }
);
test('an AR reader cannot access AP; PDF print and download dispositions are distinct', async () => {
  expect((await request(app).get('/v1/reports/payable-aging').set('Authorization', 'Bearer ar-reader')).status).toBe(403);
  const print = await request(app).get('/v1/reports/receivable-aging/print').set('Authorization', 'Bearer ar-reader');
  expect(print.headers['content-disposition']).toContain('inline;');
  const csv = await request(app).get('/v1/reports/receivable-aging/export/csv').set('Authorization', 'Bearer ar-reader');
  expect(csv.headers['content-disposition']).toContain('attachment;');
  expect(csv.headers['content-type']).toContain('text/csv');
});

const get = (path) => request(app).get(`/v1/reports${path}`).set('Authorization', 'Bearer ar-reader');
test('overview, rows and invoices are views of one position', async () => {
  const overview = await get('/receivable-aging/overview?asOf=2026-09-30');
  expect(overview.body.data).toMatchObject({ precision: 4, summary: { invoiceCount: 6 }, aging: { current: { count: 2 } } });
  ['invoices', 'signatures'].forEach((key) => expect(overview.body.data).not.toHaveProperty(key));

  const rows = await get('/receivable-aging/rows?asOf=2026-09-30&limit=2&page=2&bucket=current');
  expect(rows.body.data.pagination).toEqual({ page: 2, limit: 2, total: 2, totalPages: 1 });
  expect(getPosition).toHaveBeenLastCalledWith('site-a', 'receivable', expect.objectContaining({ asOf: '2026-09-30' }));
  expect((await get('/receivable-aging/invoices?groupId=unassigned&groupBy=unit')).body.data).toHaveLength(6);
});
test.each([
  'rows?bucket=unknown',
  'rows?limit=101',
  'rows?page=0',
  'rows?asOf=2999-12-31',
  'overview?search=x',
  'invoices',
  'invoices?groupId=bad',
  'exports/bad',
])('invalid view request rejected: %s', async (path) => {
  expect((await get(`/receivable-aging/${path}`)).status).toBe(400);
  expect(getPosition).not.toHaveBeenCalled();
});
test('a background export needs only the read right and belongs to its user', async () => {
  exportService.startExport.mockResolvedValue({ id: ID, status: 'PROCESSING' });
  exportService.getExportFile.mockResolvedValue({ body: Buffer.from('x'), fileName: 'umur-piutang.pdf', format: 'pdf' });
  const post = (path, body) => request(app).post(`/v1/reports${path}`).set('Authorization', 'Bearer ar-reader').send(body);
  const started = await post('/receivable-aging/exports', { format: 'pdf', asOf: '2026-09-30' });
  expect(started.status).toBe(202);
  expect(exportService.startExport).toHaveBeenCalledWith(expect.objectContaining({ id: 'site-a' }), 'user-a', 'receivable', {
    format: 'pdf',
    asOf: '2026-09-30',
    untagged: false,
  });
  expect((await post('/payable-aging/exports', { format: 'pdf' })).status).toBe(403);
  expect((await post('/receivable-aging/exports', { format: 'doc' })).status).toBe(400);
  const file = await get(`/receivable-aging/exports/${ID}/file`);
  expect(file.headers['content-disposition']).toBe('attachment; filename="umur-piutang.pdf"');
  expect(exportService.getExportFile).toHaveBeenCalledWith('site-a', 'user-a', 'receivable', ID);
});
