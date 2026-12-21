const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const { exportList } = require('../purchase/purchase.list.controller');
const ApiResponse = require('../../utils/ApiResponse');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const service = require('./purchaseRequest.service');
const { printPurchaseProcurement, printPurchaseRequest } = require('../purchase/purchase.print');

const view = (doc, req) => service.toView(doc, req.user, req.site.id);
const id = (req) => req.params.requestId;

module.exports.createPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseRequest(req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Permintaan pembelian berhasil dibuat', await view(doc, req));
});

module.exports.getPurchaseRequests = catchAsync(async (req, res) => {
  const result = await service.getPurchaseRequests(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar permintaan pembelian berhasil diambil', result);
});

module.exports.getPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.getVisibleRequest(id(req), req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Detail permintaan pembelian berhasil diambil', await view(doc, req));
});

module.exports.updatePurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseRequest(id(req), req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Permintaan pembelian berhasil diubah', await view(doc, req));
});

module.exports.submitPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.submitPurchaseRequest(id(req), req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Permintaan pembelian berhasil diajukan', await view(doc, req));
});

module.exports.verifyPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.verifyPurchaseRequest(id(req), req.body.note, req.site.id, req.user);
  const message = doc.verifiedAt
    ? 'Permintaan pembelian selesai diverifikasi'
    : 'Tingkat verifikasi permintaan pembelian disetujui';
  return ApiResponse.success(res, httpStatus.OK, message, await view(doc, req));
});

module.exports.returnPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.returnPurchaseRequest(id(req), req.body.note, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Permintaan pembelian dikembalikan ke pemohon', await view(doc, req));
});

module.exports.cancelPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.cancelPurchaseRequest(id(req), req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Permintaan pembelian dibatalkan', await view(doc, req));
});

module.exports.updateProcurement = catchAsync(async (req, res) => {
  const doc = await service.updateProcurement(id(req), req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Pengadaan berhasil disimpan', await view(doc, req));
});

module.exports.submitProcurement = catchAsync(async (req, res) => {
  const doc = await service.submitProcurement(id(req), req.site.id, req.user, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Pengadaan berhasil diajukan', await view(doc, req));
});

module.exports.approveProcurement = catchAsync(async (req, res) => {
  const doc = await service.approveProcurement(id(req), req.site.id, req.user, req.body.note);
  const message =
    doc.purchaseOrders && doc.purchaseOrders.length
      ? `Pengadaan disetujui. ${doc.purchaseOrders.length} pesanan dibuat sebagai draf, kirim ke vendor dari detail pesanan.`
      : 'Pengadaan disetujui';
  return ApiResponse.success(res, httpStatus.OK, message, await view(doc, req));
});

module.exports.rejectProcurement = catchAsync(async (req, res) => {
  const doc = await service.rejectProcurement(id(req), req.site.id, req.user, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Pengadaan ditolak', await view(doc, req));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addAttachments(id(req), req.body, req.files, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil ditambahkan', await view(doc, req));
});

module.exports.createOrders = catchAsync(async (req, res) => {
  const doc = await service.createOrders(id(req), req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Pesanan berhasil dibuat', await view(doc, req));
});

module.exports.printPurchaseRequest = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchaseRequest(id(req), req.site.id, req.user);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.printPurchaseProcurement = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchaseProcurement(id(req), req.site.id, req.user);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.getPurchaseRequestActivity = catchAsync(async (req, res) => {
  const doc = await service.getVisibleRequest(id(req), req.site.id, req.user);
  const log = await activity.listFor(req.site.id, ACTIVITY_DOC_TYPE.PURCHASE_REQUEST, doc._id);
  return ApiResponse.success(res, httpStatus.OK, 'Riwayat tindakan permintaan pembelian', log);
});

module.exports.exportList = exportList('requests');

module.exports.exportDocument = exportDocument('requests', 'requestId');

module.exports.exportProcurementDocument = exportDocument('procurement', 'requestId');
