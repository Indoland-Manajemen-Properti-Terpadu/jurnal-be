const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const profitLossService = require('./profitLoss.service');
const exporter = require('./profitLoss.export');
const { accountIdsOf } = require('../../utils/reportFilter');

const load = (req, paged = false) =>
  profitLossService.getProfitLoss({
    site: req.site.id,
    period: req.query.period,
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    compareStartDate: req.query.compareStartDate,
    compareEndDate: req.query.compareEndDate,
    accountIds: accountIdsOf(req.query),
    tagIds: req.query.tagIds,
    untagged: req.query.untagged,
    lang: req.query.lang,
    ...(paged ? { page: req.query.page, limit: req.query.limit } : {}),
  });

// the exports take the company name and the view of the screen (mode Rinci / Ringkas, hide zero balances) with them
const loadForExport = async (req) => {
  const report = await load(req);
  return { ...report, companyName: req.site.name };
};
const viewOf = (req) => ({ fund: req.query.fund, mode: req.query.mode, hideZero: req.query.hideZero });

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getProfitLoss = catchAsync(async (req, res) => {
  const data = await load(req, true);
  return ApiResponse.success(res, httpStatus.OK, 'Get profit loss success', data);
});

module.exports.exportPdf = catchAsync(async (req, res) => {
  const report = await loadForExport(req);
  report.companyName = await getReportCompany(req.site);
  const buffer = await exporter.toPdf(report, viewOf(req));
  return send(res, 'application/pdf', `attachment; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

// same PDF, opened inline so the browser can print it
module.exports.printPdf = catchAsync(async (req, res) => {
  const report = await loadForExport(req);
  report.companyName = await getReportCompany(req.site);
  const buffer = await exporter.toPdf(report, viewOf(req));
  return send(res, 'application/pdf', `inline; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

module.exports.exportXlsx = catchAsync(async (req, res) => {
  const report = await loadForExport(req);
  const buffer = await exporter.toXlsx(report, viewOf(req));
  return send(
    res,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `attachment; filename="${exporter.fileName(report, 'xlsx')}"`,
    buffer
  );
});

module.exports.exportCsv = catchAsync(async (req, res) => {
  const report = await loadForExport(req);
  const output = await exporter.toCsv(report, viewOf(req));
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="${exporter.fileName(report, 'csv')}"`, output);
});
