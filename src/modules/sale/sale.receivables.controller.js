const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const receivables = require('./sale.receivables');
const { dateBounds } = require('./sale.receivables.calc');

module.exports.getOverview = catchAsync(async (req, res) => {
  const data = await receivables.getOverview(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Ringkasan piutang usaha berhasil diambil', data);
});

module.exports.getCustomers = catchAsync(async (req, res) => {
  const data = await receivables.getCustomers(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar piutang per pelanggan berhasil diambil', data);
});

module.exports.getInvoices = catchAsync(async (req, res) => {
  const data = await receivables.getInvoices(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar faktur piutang berhasil diambil', data);
});

module.exports.getCustomerDetail = catchAsync(async (req, res) => {
  const data = await receivables.getCustomerDetail(req.site.id, req.params.customerId);
  return ApiResponse.success(res, httpStatus.OK, 'Detail piutang pelanggan berhasil diambil', data);
});

module.exports.exportCsv = catchAsync(async (req, res) => {
  const csv = await receivables.exportCsv(req.site.id, req.query);
  const view = req.query.view || 'invoices';
  const asOf = req.query.asOf || dateBounds().asOf;
  const buffer = Buffer.from(`\uFEFF${csv}`, 'utf8');
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="piutang-${view}-${asOf}.csv"`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
