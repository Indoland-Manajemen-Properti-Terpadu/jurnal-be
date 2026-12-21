const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const { exportList } = require('../purchase/purchase.list.controller');
const ApiResponse = require('../../utils/ApiResponse');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const service = require('./goodsReceipt.service');
const { printGoodsReceipt } = require('../purchase/purchase.print');

const id = (req) => req.params.receiptId;
const view = (doc, req) => service.toView(doc, req.user, req.site.id);

module.exports.createGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.createGoodsReceipt(req.body, req.site.id, req.user.id, req.files || []);
  return ApiResponse.success(res, httpStatus.CREATED, 'Penerimaan berhasil dicatat', await view(doc, req));
});

module.exports.getGoodsReceipts = catchAsync(async (req, res) => {
  const result = await service.getGoodsReceipts(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar penerimaan berhasil diambil', result);
});

module.exports.getGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.getGoodsReceiptById(id(req), req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail penerimaan berhasil diambil', await view(doc, req));
});

module.exports.approveGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.approveGoodsReceipt(id(req), req.site.id, req.user, req.body.note);
  return ApiResponse.success(res, httpStatus.OK, 'BAPP disetujui', await view(doc, req));
});

module.exports.rejectGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.rejectGoodsReceipt(id(req), req.site.id, req.user, req.body.reason);
  return ApiResponse.success(res, httpStatus.OK, 'BAPP ditolak', await view(doc, req));
});

module.exports.resubmitGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.resubmitGoodsReceipt(id(req), req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'BAPP diajukan ulang', await view(doc, req));
});

module.exports.voidGoodsReceipt = catchAsync(async (req, res) => {
  const doc = await service.voidGoodsReceipt(id(req), req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penerimaan dibatalkan', await view(doc, req));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addGoodsReceiptAttachments(id(req), req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await view(doc, req));
});

module.exports.printGoodsReceipt = catchAsync(async (req, res) => {
  const { buffer, filename } = await printGoodsReceipt(id(req), req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.getGoodsReceiptActivity = catchAsync(async (req, res) => {
  const doc = await service.getGoodsReceiptById(id(req), req.site.id);
  const log = await activity.listFor(req.site.id, ACTIVITY_DOC_TYPE.GOODS_RECEIPT, doc._id);
  return ApiResponse.success(res, httpStatus.OK, 'Riwayat tindakan penerimaan', log);
});

module.exports.exportList = exportList('receipts');

module.exports.exportDocument = exportDocument('receipts', 'receiptId');
