const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./goodsReceipt.service');

module.exports.createGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.createGoodsReceipt(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Penerimaan barang berhasil dicatat', doc);
});

module.exports.getGoodsReceipts = catchAsync(async (req, res) => {
  const result = await service.getGoodsReceipts(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar penerimaan barang berhasil diambil', result);
});

module.exports.getGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.getGoodsReceiptById(req.params.receiptId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail penerimaan barang berhasil diambil', doc);
});

module.exports.voidGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.voidGoodsReceipt(req.params.receiptId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penerimaan barang berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addGoodsReceiptAttachments(req.params.receiptId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});
