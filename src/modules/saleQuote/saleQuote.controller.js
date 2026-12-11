const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./saleQuote.service');

module.exports.createSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.createSaleQuote(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Penawaran berhasil dibuat', doc);
});

module.exports.getSaleQuotes = catchAsync(async (req, res) => {
  const result = await service.getSaleQuotes(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar penawaran berhasil diambil', result);
});

module.exports.getSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.getSaleQuoteDetail(req.params.quoteId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail penawaran berhasil diambil', doc);
});

module.exports.updateSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.updateSaleQuote(req.params.quoteId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran berhasil diubah', doc);
});

module.exports.sendSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.sendSaleQuote(req.params.quoteId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran berhasil dikirim', doc);
});

module.exports.resendSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.resendSaleQuote(req.params.quoteId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Email penawaran berhasil dikirim ulang', doc);
});

module.exports.reviseSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.reviseSaleQuote(req.params.quoteId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran dikembalikan ke draf', doc);
});

module.exports.duplicateSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.duplicateSaleQuote(req.params.quoteId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Penawaran berhasil diduplikat', doc);
});

module.exports.deleteSaleQuote = catchAsync(async (req, res) => {
  await service.deleteSaleQuote(req.params.quoteId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran berhasil dihapus');
});

module.exports.acceptSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.acceptSaleQuote(req.params.quoteId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran ditandai diterima', doc);
});

module.exports.rejectSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.rejectSaleQuote(req.params.quoteId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran ditandai ditolak', doc);
});

module.exports.voidSaleQuote = catchAsync(async (req, res) => {
  const doc = await service.voidSaleQuote(req.params.quoteId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addSaleQuoteAttachments(req.params.quoteId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});

module.exports.printSaleQuote = catchAsync(async (req, res) => {
  const { buffer, filename } = await service.printSaleQuote(req.params.quoteId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
