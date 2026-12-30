const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const { getReportCompany } = require('../../utils/reportCompany');
const settingService = require('../setting/setting.service');
const returnService = require('../saleReturn/saleReturn.service');
const receivables = require('./sale.receivables');
const { dateBounds } = require('./sale.receivables.calc');
const { allPages } = require('./saleList.export.controller');
const exporter = require('./saleList.export');
const { buildReturns, buildReceivables } = require('./saleFollowup.export');

const send = async (res, report, format, company, filename) => {
  if (!['pdf', 'xlsx', 'csv'].includes(format)) throw new ApiError(httpStatus.BAD_REQUEST, 'Format ekspor tidak valid');
  let body;
  if (format === 'pdf') body = await exporter.toPdf(report, company);
  else if (format === 'xlsx') body = await exporter.toXlsx(report);
  else body = exporter.toCsv(report);
  const mime = {
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv; charset=utf-8',
  };
  res.setHeader('Content-Type', mime[format]);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}-${new Date().toISOString().slice(0, 10)}.${format}"`
  );
  return res.send(body);
};

module.exports.exportReturns = catchAsync(async (req, res) => {
  const [docs, company, precision] = await Promise.all([
    allPages((query) => returnService.getSaleReturns(req.site.id, query, req.user), req.query),
    getReportCompany(req.site),
    settingService.getDecimalPrecision(req.site.id),
  ]);
  const report = buildReturns(docs, company, new Date(), precision, req.query);
  return send(res, report, req.params.format, company, 'Retur-Penjualan');
});

module.exports.exportReceivables = catchAsync(async (req, res) => {
  const { view = 'invoices', asOf = dateBounds().asOf } = req.query;
  const options = { ...req.query, page: 1, limit: 50001 };
  const [data, company] = await Promise.all([
    view === 'customers' ? receivables.getCustomers(req.site.id, options) : receivables.getInvoices(req.site.id, options),
    getReportCompany(req.site),
  ]);
  if (data.pagination.total > 50000)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Terlalu banyak baris untuk diekspor. Tambahkan filter lalu coba lagi.');
  const report = buildReceivables(view, data, company, asOf);
  return send(
    res,
    report,
    req.params.format,
    company,
    view === 'customers' ? 'Piutang-Usaha-per-Pelanggan' : 'Piutang-Usaha-per-Faktur'
  );
});
