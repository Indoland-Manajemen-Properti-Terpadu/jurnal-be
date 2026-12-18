const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const cashFlowService = require('./cashFlow.service');
const exporter = require('./cashFlow.export');

const load = (req) => cashFlowService.getCashFlow({ ...req.query, site: req.site.id });

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getCashFlow = catchAsync(async (req, res) => {
  const data = await load(req);
  return ApiResponse.success(res, httpStatus.OK, 'Get cash flow success', data);
});

module.exports.getTransactions = catchAsync(async (req, res) => {
  const data = await cashFlowService.getTransactions({ ...req.query, site: req.site.id });
  return ApiResponse.success(res, httpStatus.OK, 'Get cash flow transactions success', data);
});

module.exports.exportTransactions = catchAsync(async (req, res) => {
  const data = await cashFlowService.getTransactions({ ...req.query, site: req.site.id });
  const output = await exporter.transactionsCsv(data.transactions);
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="rincian-${exporter.fileName(data, 'csv')}"`, output);
});

module.exports.getMappings = catchAsync(async (req, res) =>
  ApiResponse.success(res, httpStatus.OK, 'Get cash flow mappings success', await cashFlowService.getMappings(req.site.id))
);

module.exports.updateMappings = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Cash flow mappings updated',
    await cashFlowService.updateMappings(req.site.id, req.body.entries)
  )
);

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
  const output = await exporter.toCsv(report);
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="${exporter.fileName(report, 'csv')}"`, output);
});
