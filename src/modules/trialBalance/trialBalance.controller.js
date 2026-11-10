const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { accountIdsOf } = require('../../utils/reportFilter');
const trialBalanceService = require('./trialBalance.service');
const exporter = require('./trialBalance.export');

const load = (req, paged = false) =>
  trialBalanceService.getTrialBalance({
    site: req.site.id,
    period: req.query.period,
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    accountIds: accountIdsOf(req.query),
    ...(paged ? { page: req.query.page, limit: req.query.limit } : {}),
  });

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getTrialBalance = catchAsync(async (req, res) => {
  const data = await load(req, true);
  return ApiResponse.success(res, httpStatus.OK, 'Get trial balance success', data);
});

module.exports.exportPdf = catchAsync(async (req, res) => {
  const report = await load(req);
  const buffer = await exporter.toPdf(report, req.site.name);
  return send(res, 'application/pdf', `attachment; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

// same PDF, opened inline so the browser can print it
module.exports.printPdf = catchAsync(async (req, res) => {
  const report = await load(req);
  const buffer = await exporter.toPdf(report, req.site.name);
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
  const output = await exporter.toCsv(report);
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="${exporter.fileName(report, 'csv')}"`, output);
});
