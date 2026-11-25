const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const balanceSheetService = require('./balanceSheet.service');
const exporter = require('./balanceSheet.export');

const load = (req) => {
  const { date, endDate, startDate, showZero, summary, compare, compareStartDate, compareEndDate } = req.query;
  return balanceSheetService.getBalanceSheet({
    site: req.site.id,
    endDate: endDate || date,
    startDate,
    showZero,
    summary,
    compare,
    compareStartDate,
    compareEndDate,
  });
};

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getBalanceSheet = catchAsync(async (req, res) => {
  const data = await load(req);
  return ApiResponse.success(res, httpStatus.OK, 'Get balance sheet success', data);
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
  const buffer = await exporter.toXlsx(report, req.site.name);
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
