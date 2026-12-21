const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const { exportList } = require('../purchase/purchase.list.controller');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseOrder.service');
const advancePlanCancellation = require('./purchaseOrder.advancePlanCancellation.service');
const reorder = require('./purchaseOrder.reorder');
const priceChange = require('./purchaseOrder.priceChange');
const { printPurchaseOrder } = require('../purchase/purchase.print');

const id = (req) => req.params.orderId;

module.exports.getPurchaseOrders = catchAsync(async (req, res) => {
  const result = await service.getPurchaseOrders(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar PO/SPK berhasil diambil', result);
});

module.exports.getPurchaseOrder = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseOrderById(id(req), req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail PO/SPK berhasil diambil',
    await service.toView(doc, req.site.id, req.user)
  );
});

module.exports.listReorderSources = catchAsync(async (req, res) => {
  const result = await reorder.listSources(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar sumber pesan ulang berhasil diambil', result);
});

module.exports.previewReorder = catchAsync(async (req, res) => {
  const result = await reorder.preview(id(req), req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau pesan ulang berhasil dihitung', result);
});

module.exports.submitReorder = catchAsync(async (req, res) => {
  const submitted = await reorder.submit(id(req), req.body, req.site.id, req.user);
  const doc = await service.getPurchaseOrderById(submitted.id, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Pesan ulang diajukan',
    await service.toView(doc, req.site.id, req.user)
  );
});

const decideReorder = (reject) =>
  catchAsync(async (req, res) => {
    await reorder.decide(id(req), req.body, req.site.id, req.user, reject);
    const doc = await service.getPurchaseOrderById(id(req), req.site.id);
    const message = reject ? 'Pesan ulang ditolak' : 'Persetujuan pesan ulang dicatat';
    return ApiResponse.success(res, httpStatus.OK, message, await service.toView(doc, req.site.id, req.user));
  });

module.exports.approveReorder = decideReorder(false);
module.exports.rejectReorder = decideReorder(true);

module.exports.getPriceChanges = catchAsync(async (req, res) => {
  const result = await priceChange.getPriceChanges(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar perubahan harga PO/SPK berhasil diambil', result);
});

module.exports.createPriceChange = catchAsync(async (req, res) => {
  const result = await priceChange.createPriceChange(id(req), req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Perubahan harga PO/SPK diajukan', result);
});

const decidePriceChange = (reject) =>
  catchAsync(async (req, res) => {
    const result = await priceChange.decidePriceChange(req.params.changeId, req.body, req.site.id, req.user, reject);
    return ApiResponse.success(
      res,
      httpStatus.OK,
      reject ? 'Perubahan harga PO/SPK ditolak' : 'Persetujuan perubahan harga dicatat',
      result
    );
  });

module.exports.approvePriceChange = decidePriceChange(false);
module.exports.rejectPriceChange = decidePriceChange(true);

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

module.exports.cancelAdvancePlan = catchAsync(async (req, res) => {
  const doc = await advancePlanCancellation.cancelAdvancePlan(id(req), req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pembatalan DP diajukan', await service.toView(doc, req.site.id, req.user));
});

module.exports.approveAdvancePlan = catchAsync(async (req, res) => {
  const doc = await advancePlanCancellation.cancelAdvancePlan(id(req), null, req.site.id, req.user.id, {
    actor: req.user,
    note: req.body.note,
  });
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Persetujuan pembatalan DP dicatat',
    await service.toView(doc, req.site.id, req.user)
  );
});

module.exports.rejectAdvancePlan = catchAsync(async (req, res) => {
  const doc = await advancePlanCancellation.rejectAdvancePlan(id(req), req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Pembatalan DP ditolak', await service.toView(doc, req.site.id, req.user));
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

module.exports.exportList = exportList('orders');

module.exports.exportDocument = exportDocument('orders', 'orderId');
