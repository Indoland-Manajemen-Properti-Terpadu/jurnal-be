const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const generalLedgerService = require('./generalLedger.service');
const ApiResponse = require('../../utils/ApiResponse');
const exporter = require('./generalLedger.export');

const accountIdsOf = (req) => (req.query.accountIds ? [].concat(req.query.accountIds) : undefined);

const load = (req) =>
  generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    accountIds: accountIdsOf(req),
    tagIds: req.query.tagIds,
    untagged: req.query.untagged,
  });

const send = (res, contentType, filename, body) => {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(body);
};

module.exports.getGeneralLedger = catchAsync(async (req, res) => {
  const data = await generalLedgerService.getGeneralLedger({
    site: req.site.id,
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    accountIds: accountIdsOf(req),
    tagIds: req.query.tagIds,
    untagged: req.query.untagged,
    page: req.query.page,
    limit: req.query.limit,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get general ledger success', data);
});

module.exports.exportGeneralLedgerPdf = catchAsync(async (req, res) => {
  const data = await load(req);
  let buffer;
  try {
    buffer = await exporter.toPdf(data, req.query.startDate, req.query.endDate, await getReportCompany(req.site));
  } catch {
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({ message: 'Gagal generate PDF' });
  }
  return send(res, 'application/pdf', exporter.fileName(req.query.startDate, req.query.endDate, 'pdf'), buffer);
});

module.exports.exportGeneralLedgerXlsx = catchAsync(async (req, res) => {
  const data = await load(req);
  const buffer = await exporter.toXlsx(data, req.query.startDate, req.query.endDate, req.site.name);
  return send(
    res,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    exporter.fileName(req.query.startDate, req.query.endDate, 'xlsx'),
    buffer
  );
});

module.exports.exportGeneralLedgerCsv = catchAsync(async (req, res) => {
  const data = await load(req);
  const output = await exporter.toCsv(data, req.query.startDate, req.query.endDate, req.site.name);
  return send(res, 'text/csv; charset=utf-8', exporter.fileName(req.query.startDate, req.query.endDate, 'csv'), output);
});
