const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./saleOrder.service');

module.exports.createSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.createSaleOrder(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Pesanan berhasil dibuat', doc);
});

module.exports.createFromQuote = catchAsync(async (req, res) => {
  const doc = await service.createSaleOrderFromQuote(req.params.quoteId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Pesanan berhasil dibuat dari penawaran', doc);
});

module.exports.getSaleOrders = catchAsync(async (req, res) => {
  const result = await service.getSaleOrders(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar pesanan berhasil diambil', result);
});

module.exports.getSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.getSaleOrderDetail(req.params.orderId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail pesanan berhasil diambil', doc);
});

module.exports.updateSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.updateSaleOrder(req.params.orderId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pesanan berhasil diubah', doc);
});

module.exports.sendSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.sendSaleOrder(req.params.orderId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pesanan berhasil dikirim', doc);
});

module.exports.resendSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.resendSaleOrder(req.params.orderId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Email pesanan berhasil dikirim ulang', doc);
});

module.exports.printSaleOrder = catchAsync(async (req, res) => {
  const { buffer, filename } = await service.printSaleOrder(req.params.orderId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.confirmSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.confirmSaleOrder(req.params.orderId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pesanan ditandai dikonfirmasi', doc);
});

module.exports.cancelSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.cancelSaleOrder(req.params.orderId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pesanan berhasil dibatalkan', doc);
});

module.exports.duplicateSaleOrder = catchAsync(async (req, res) => {
  const doc = await service.duplicateSaleOrder(req.params.orderId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Pesanan berhasil diduplikat', doc);
});

module.exports.deleteSaleOrder = catchAsync(async (req, res) => {
  await service.deleteSaleOrder(req.params.orderId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pesanan berhasil dihapus');
});
