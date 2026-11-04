const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseReturn.service');

module.exports.createPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseReturn(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Retur pembelian berhasil dibuat', doc);
});

module.exports.getPurchaseReturns = catchAsync(async (req, res) => {
  const result = await service.getPurchaseReturns(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar retur pembelian berhasil diambil', result);
});

module.exports.getPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseReturnById(req.params.returnId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail retur pembelian berhasil diambil', doc);
});

module.exports.updatePurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseReturn(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur pembelian berhasil diubah', doc);
});

module.exports.postPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.postPurchaseReturn(req.params.returnId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Retur pembelian berhasil diposting dan dijurnal', doc);
});

module.exports.voidPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseReturn(req.params.returnId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur pembelian berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseReturnAttachments(req.params.returnId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});
