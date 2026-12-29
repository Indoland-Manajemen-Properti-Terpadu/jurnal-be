const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const equityChangeService = require('./equityChange.service');
const exporter = require('./equityChange.export');

const load = (req) =>
  equityChangeService.getEquityChange({
    site: req.site.id,
    period: req.query.period,
    lang: req.query.lang,
    view: req.query.view,
    breakdown: req.query.breakdown,
    compareStartDate: req.query.compareStartDate,
    compareEndDate: req.query.compareEndDate,
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    tagIds: req.query.tagIds,
    untagged: req.query.untagged,
  });

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getEquityChange = catchAsync(async (req, res) => {
  const data = await load(req);
  return ApiResponse.success(res, httpStatus.OK, 'Get equity change success', data);
});

module.exports.exportPdf = catchAsync(async (req, res) => {
  const report = await load(req);
  const buffer = await exporter.toPdf(report, await getReportCompany(req.site));
  return send(res, 'application/pdf', `attachment; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

// same PDF, opened inline so the browser can print it
module.exports.printPdf = catchAsync(async (req, res) => {
  const report = await load(req);
  const buffer = await exporter.toPdf(report, await getReportCompany(req.site));
  return send(res, 'application/pdf', `inline; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

module.exports.exportXlsx = catchAsync(async (req, res) => {
  const report = await load(req);
  const buffer = exporter.toXlsx(report, req.site.name);
  return send(
    res,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `attachment; filename="${exporter.fileName(report, 'xlsx')}"`,
    buffer
  );
});

module.exports.exportCsv = catchAsync(async (req, res) => {
  const report = await load(req);
  const output = await exporter.toCsv(report, req.site.name);
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="${exporter.fileName(report, 'csv')}"`, output);
});
