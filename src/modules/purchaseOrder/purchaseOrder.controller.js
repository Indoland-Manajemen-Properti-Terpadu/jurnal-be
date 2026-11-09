const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { withApprovalView } = require('../purchase/purchase.common');
const service = require('./purchaseOrder.service');
const { printPurchaseOrder } = require('../purchase/purchase.print');

module.exports.createPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseOrder(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Purchase order berhasil dibuat', doc);
});

module.exports.getPurchaseOrders = catchAsync(async (req, res) => {
  const result = await service.getPurchaseOrders(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar purchase order berhasil diambil', result);
});

module.exports.getPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseOrderById(req.params.orderId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail purchase order berhasil diambil',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.updatePurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseOrder(req.params.orderId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Purchase order berhasil diubah', doc);
});

module.exports.submitPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.submitPurchaseOrder(req.params.orderId, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase order berhasil diajukan',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.approvePurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.approvePurchaseOrder(req.params.orderId, req.site.id, req.user, req.body.note);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase order berhasil disetujui',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.rejectPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.rejectPurchaseOrder(req.params.orderId, req.site.id, req.user, req.body.reason);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase order berhasil ditolak',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.closePurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.closePurchaseOrder(req.params.orderId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Purchase order berhasil ditutup', doc);
});

module.exports.voidPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseOrder(req.params.orderId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Purchase order berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseOrderAttachments(req.params.orderId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});

module.exports.printPurchaseOrder = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchaseOrder(req.params.orderId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
