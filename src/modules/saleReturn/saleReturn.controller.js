const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const service = require('./saleReturn.service');
const refundRequestService = require('./saleReturn.refundRequest');
const paymentRequestService = require('../purchasePayment/paymentRequest.service');

module.exports.createSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.createSaleReturn(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Retur penjualan berhasil dibuat', doc);
});

module.exports.getSaleReturns = catchAsync(async (req, res) => {
  const result = await service.getSaleReturns(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar retur penjualan berhasil diambil', result);
});

module.exports.getSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.getSaleReturnDetail(req.params.returnId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Detail retur penjualan berhasil diambil', doc);
});

module.exports.updateSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.updateSaleReturn(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan berhasil diubah', doc);
});

module.exports.postSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.postSaleReturn(req.params.returnId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan diajukan untuk persetujuan', doc);
});

module.exports.voidSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.voidSaleReturn(req.params.returnId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan berhasil dibatalkan', doc);
});

module.exports.refundSaleReturn = catchAsync(async () => {
  throw new ApiError(httpStatus.GONE, 'Gunakan pengajuan refund melalui Payment Request');
});

module.exports.requestSaleReturnRefund = catchAsync(async (req, res) => {
  const doc = await refundRequestService.requestSaleReturnRefund(req.params.returnId, req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Refund diajukan melalui Payment Request',
    await paymentRequestService.toView(doc, req.user, req.site.id)
  );
});

module.exports.unrefundSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.unrefundSaleReturn(req.params.returnId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pengembalian dana berhasil dibatalkan', doc);
});

module.exports.deleteSaleReturn = catchAsync(async (req, res) => {
  await service.deleteSaleReturn(req.params.returnId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Draf retur penjualan berhasil dihapus');
});

module.exports.applyReturnCredit = catchAsync(async (req, res) => {
  const doc = await service.applyReturnCredit(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Kredit retur berhasil dipakai pada faktur', doc);
});

module.exports.unapplyReturnCredit = catchAsync(async (req, res) => {
  const doc = await service.unapplyReturnCredit(req.params.returnId, req.params.applicationId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pemakaian kredit berhasil dibatalkan', doc);
});

module.exports.printSaleReturn = catchAsync(async (req, res) => {
  const { buffer, filename } = await service.printSaleReturn(req.params.returnId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.approveSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.approveSaleReturn(
    req.params.returnId,
    req.body.note,
    req.site.id,
    req.user,
    req.body.approvalStage
  );
  return ApiResponse.success(res, httpStatus.OK, 'Persetujuan retur tersimpan', doc);
});
module.exports.rejectSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.rejectSaleReturn(req.params.returnId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Retur ditolak', doc);
});
