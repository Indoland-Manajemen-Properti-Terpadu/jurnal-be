jest.mock('../../../src/utils/reportCompany', () => ({
  getReportCompany: jest.fn().mockResolvedValue({ name: 'PT Profile', address: 'Jl. Sample' }),
}));
jest.mock('../../../src/middlewares/auth', () => () => (req, res, next) => {
  if (!req.headers.authorization) return res.status(401).json({ code: 401 });
  req.site = { id: 'site-a', name: 'PT Sample' };
  req.user = {
    mergedPermissions:
      req.headers.authorization === 'Bearer ar-reader' ? [{ menu: { menuId: 'JP-GL-AR-AGING' }, read: true }] : [],
  };
  return next();
});
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getReport: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.today', () => ({ getReceivableSummaryReport: jest.fn() }));
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-test')) }));
const express = require('express');
const request = require('supertest');
const routes = require('../../../src/modules/agingReport/agingReport.routes');
const service = require('../../../src/modules/agingReport/agingReport.service');
const { getReceivableSummaryReport } = require('../../../src/modules/agingReport/agingReport.today');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

const app = express();
app.use('/v1/reports', routes);
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) =>
  res.status(error.statusCode || 500).json({ code: error.statusCode || 500, message: error.message })
);
beforeEach(() => {
  jest.clearAllMocks();
  service.getReport.mockResolvedValue(agingReportFixture());
  getReceivableSummaryReport.mockResolvedValue(agingReportFixture());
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
test('the page and the receivable files read the summary; payables get the full report', async () => {
  const get = (path) => request(app).get(`/v1/reports${path}`).set('Authorization', 'Bearer ar-reader');
  expect((await get('/receivable-aging?detail=summary')).body.data).toMatchObject({ asOf: '2026-09-30' });
  expect(getReceivableSummaryReport).toHaveBeenCalledWith('site-a', { groupBy: 'party', search: '', untagged: false });
  await get('/receivable-aging/export/csv?asOf=2026-09-30');
  expect(getReceivableSummaryReport).toHaveBeenLastCalledWith('site-a', { asOf: '2026-09-30', groupBy: 'party' });
  expect(service.getReport).not.toHaveBeenCalled();
  expect((await get('/receivable-aging?detail=other')).status).toBe(400);
});
test.each([
  '/receivable-aging',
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
