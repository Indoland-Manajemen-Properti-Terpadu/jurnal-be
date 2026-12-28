const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseReturn.service');

module.exports.createPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseReturn(req.body, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Retur pembelian berhasil dibuat',
    await service.toView(doc, req.site.id)
  );
});

module.exports.getPurchaseReturns = catchAsync(async (req, res) => {
  const result = await service.getPurchaseReturns(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar retur pembelian berhasil diambil', result);
});

module.exports.getPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseReturnById(req.params.returnId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail retur pembelian berhasil diambil',
    await service.toView(doc, req.site.id)
  );
});

module.exports.updatePurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseReturn(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur pembelian berhasil diubah', await service.toView(doc, req.site.id));
});

module.exports.postPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.postPurchaseReturn(req.params.returnId, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Retur pembelian berhasil diposting dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.voidPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseReturn(req.params.returnId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Retur pembelian berhasil dibatalkan',
    await service.toView(doc, req.site.id)
  );
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseReturnAttachments(req.params.returnId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await service.toView(doc, req.site.id));
});

module.exports.refundPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.refundPurchaseReturn(req.params.returnId, req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Refund retur berhasil dicatat dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.exportReturnsList = require('../purchase/purchase.list.controller').exportList('returns');
