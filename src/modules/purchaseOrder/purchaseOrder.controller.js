const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseOrder.service');
const { printPurchaseOrder } = require('../purchase/purchase.print');

const id = (req) => req.params.orderId;

module.exports.getPurchaseOrders = catchAsync(async (req, res) => {
  const result = await service.getPurchaseOrders(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar PO/SPK berhasil diambil', result);
});

module.exports.getPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseOrderById(id(req), req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail PO/SPK berhasil diambil', await service.toView(doc, req.site.id));
});

module.exports.updatePurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseOrder(id(req), req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'PO/SPK berhasil diubah', await service.toView(doc, req.site.id));
});

module.exports.sendPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.sendPurchaseOrder(id(req), req.body, req.site.id, req.user.id);
  const message = doc.sentByEmail ? 'PO/SPK dikirim ke email vendor' : 'PO/SPK ditandai terkirim ke vendor';
  return ApiResponse.success(res, httpStatus.OK, message, await service.toView(doc, req.site.id));
});

module.exports.closePurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.closePurchaseOrder(id(req), req.body.note, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'PO/SPK ditutup', await service.toView(doc, req.site.id));
});

module.exports.voidPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseOrder(id(req), req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'PO/SPK dibatalkan', await service.toView(doc, req.site.id));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseOrderAttachments(id(req), req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await service.toView(doc, req.site.id));
});

module.exports.printPurchaseOrder = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchaseOrder(id(req), req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
