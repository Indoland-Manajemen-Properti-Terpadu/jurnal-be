const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const budgetService = require('./budget.service');
const exporter = require('./budget.export');

const filterOf = (req) => ({
  site: req.site.id,
  budgetId: req.query.budgetId,
  period: req.query.period,
  startDate: req.query.startDate,
  endDate: req.query.endDate,
});

const loadIncomeStatement = (req, paged = false) =>
  budgetService.getBudgetIncomeStatement({
    ...filterOf(req),
    lang: req.query.lang,
    ...(paged ? { page: req.query.page, limit: req.query.limit } : {}),
  });

const send = (res, contentType, disposition, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', disposition);
  return res.send(body);
};

module.exports.getBudgetSummary = catchAsync(async (req, res) => {
  const data = await budgetService.getBudgetSummary(filterOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Get budget summary success', data);
});

module.exports.getBudgetIncomeStatement = catchAsync(async (req, res) => {
  const data = await loadIncomeStatement(req, true);
  return ApiResponse.success(res, httpStatus.OK, 'Get budget income statement success', data);
});

module.exports.exportPdf = catchAsync(async (req, res) => {
  const report = await loadIncomeStatement(req);
  const buffer = await exporter.toPdf(report, req.site.name);
  return send(res, 'application/pdf', `attachment; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

// same PDF, opened inline so the browser can print it
module.exports.printPdf = catchAsync(async (req, res) => {
  const report = await loadIncomeStatement(req);
  const buffer = await exporter.toPdf(report, req.site.name);
  return send(res, 'application/pdf', `inline; filename="${exporter.fileName(report, 'pdf')}"`, buffer);
});

module.exports.exportXlsx = catchAsync(async (req, res) => {
  const report = await loadIncomeStatement(req);
  const buffer = exporter.toXlsx(report, req.site.name);
  return send(
    res,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `attachment; filename="${exporter.fileName(report, 'xlsx')}"`,
    buffer
  );
});

module.exports.exportCsv = catchAsync(async (req, res) => {
  const report = await loadIncomeStatement(req);
  const output = await exporter.toCsv(report);
  return send(res, 'text/csv; charset=utf-8', `attachment; filename="${exporter.fileName(report, 'csv')}"`, output);
});

module.exports.getBudgets = catchAsync(async (req, res) => {
  const data = await budgetService.getBudgets(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get budgets success', data);
});

module.exports.getBudget = catchAsync(async (req, res) => {
  const data = await budgetService.getBudgetDetail(req.site.id, req.params.budgetId);
  return ApiResponse.success(res, httpStatus.OK, 'Get budget success', data);
});

module.exports.createBudget = catchAsync(async (req, res) => {
  const data = await budgetService.createBudget(req.site.id, req.body);
  return ApiResponse.success(res, httpStatus.CREATED, 'Anggaran berhasil dibuat', data);
});

module.exports.updateBudget = catchAsync(async (req, res) => {
  const data = await budgetService.updateBudget(req.site.id, req.params.budgetId, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Anggaran berhasil diperbarui', data);
});

module.exports.deleteBudget = catchAsync(async (req, res) => {
  await budgetService.deleteBudget(req.site.id, req.params.budgetId);
  return ApiResponse.success(res, httpStatus.OK, 'Anggaran berhasil dihapus', null);
});

const loadManagement = (req, paged = false) =>
  budgetService.getBudgetManagement({
    site: req.site.id,
    budgetId: req.query.budgetId,
    lang: req.query.lang,
    ...(paged ? { page: req.query.page, limit: req.query.limit } : {}),
  });

module.exports.getBudgetManagement = catchAsync(async (req, res) => {
  const data = await loadManagement(req, true);
  return ApiResponse.success(res, httpStatus.OK, 'Get budget management success', data);
});

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const disposition = (kind, report, ext) => `${kind}; filename="${exporter.managementFileName(report, ext)}"`;

module.exports.exportManagementPdf = catchAsync(async (req, res) => {
  const report = await loadManagement(req);
  const buffer = await exporter.managementToPdf(report, req.site.name);
  return send(res, 'application/pdf', disposition('attachment', report, 'pdf'), buffer);
});

// same PDF, opened inline so the browser can print it
module.exports.printManagementPdf = catchAsync(async (req, res) => {
  const report = await loadManagement(req);
  const buffer = await exporter.managementToPdf(report, req.site.name);
  return send(res, 'application/pdf', disposition('inline', report, 'pdf'), buffer);
});

module.exports.exportManagementXlsx = catchAsync(async (req, res) => {
  const report = await loadManagement(req);
  return send(res, XLSX_TYPE, disposition('attachment', report, 'xlsx'), exporter.managementToXlsx(report, req.site.name));
});

module.exports.exportManagementCsv = catchAsync(async (req, res) => {
  const report = await loadManagement(req);
  const output = await exporter.managementToCsv(report);
  return send(res, 'text/csv; charset=utf-8', disposition('attachment', report, 'csv'), output);
});
