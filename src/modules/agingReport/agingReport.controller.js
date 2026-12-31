const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./agingReport.service');
const { getPosition, prepareUsualDates } = require('./agingReport.position');
const { getReceivableSummaryReport } = require('./agingReport.today');
const views = require('./agingReport.views');
const exportService = require('./agingReport.export.service');
const { CONTENT_TYPES } = require('./agingReport.export.constant');

const sendFile = (res, { body, fileName, format }, disposition = 'attachment') => {
  res.setHeader('Content-Type', CONTENT_TYPES[format]);
  res.setHeader('Content-Disposition', `${disposition}; filename="${fileName}"`);
  return res.send(body);
};

const report = (kind) =>
  catchAsync(async (req, res) => {
    const { detail, ...options } = req.query;
    const page =
      kind === 'receivable' && detail === 'summary'
        ? await getReceivableSummaryReport(req.site.id, options)
        : await service.getReport(req.site.id, kind, options);
    return ApiResponse.success(res, httpStatus.OK, 'Laporan umur berhasil dimuat', page);
  });

const view = (kind, build) =>
  catchAsync(async (req, res) => {
    const position = await getPosition(req.site.id, kind, req.query);
    return ApiResponse.success(res, httpStatus.OK, 'Laporan umur berhasil dimuat', build(position, req.query));
  });
const overview = (kind) =>
  catchAsync(async (req, res) => {
    const position = await getPosition(req.site.id, kind, req.query);
    ApiResponse.success(res, httpStatus.OK, 'Laporan umur berhasil dimuat', views.overviewView(position));
    prepareUsualDates(req.site.id, kind);
  });
const rows = (kind) => view(kind, views.rowsView);
const invoices = (kind) => view(kind, views.invoicesView);

const file = (kind, format, disposition) =>
  catchAsync(async (req, res) => {
    const { asOf, tagIds, untagged } = req.query;
    const built = await exportService.buildFile(req.site, kind, format, { asOf, tagIds, untagged });
    return sendFile(res, { ...built, format }, disposition);
  });

const startExport = (kind) =>
  catchAsync(async (req, res) => {
    const job = await exportService.startExport(req.site, req.user.id, kind, req.body);
    return ApiResponse.success(res, httpStatus.ACCEPTED, 'Ekspor sedang disiapkan', job);
  });
const getExport = (kind) =>
  catchAsync(async (req, res) => {
    const job = await exportService.getExport(req.site.id, req.user.id, kind, req.params.exportId);
    return ApiResponse.success(res, httpStatus.OK, 'Status ekspor berhasil dimuat', job);
  });
const downloadExport = (kind) =>
  catchAsync(async (req, res) =>
    sendFile(res, await exportService.getExportFile(req.site.id, req.user.id, kind, req.params.exportId))
  );

module.exports = { report, overview, rows, invoices, file, startExport, getExport, downloadExport };
