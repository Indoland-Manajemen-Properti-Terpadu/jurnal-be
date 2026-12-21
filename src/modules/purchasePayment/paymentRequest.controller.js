const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const { exportList } = require('../purchase/purchase.list.controller');
const ApiResponse = require('../../utils/ApiResponse');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const service = require('./paymentRequest.service');
const { printPaymentRequest } = require('../purchase/purchase.print');

const id = (req) => req.params.requestId;
const view = (doc, req) => service.toView(doc, req.user, req.site.id);

module.exports.createPaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.createPaymentRequest(req.body, req.site.id, req.user.id, req.files || []);
  req.filesCommitted = true;
  const saved = req.files && req.files.length ? await service.getPaymentRequestById(doc._id, req.site.id) : doc;
  return ApiResponse.success(res, httpStatus.CREATED, 'Payment request berhasil dibuat', await view(saved, req));
});

module.exports.getPaymentRequests = catchAsync(async (req, res) => {
  const result = await service.getPaymentRequests(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar payment request berhasil diambil', result);
});

module.exports.getVendorOptions = catchAsync(async (req, res) => {
  const result = await service.getVendorOptions(req.site.id, req.query.source);
  return ApiResponse.success(res, httpStatus.OK, 'Vendor untuk payment request berhasil diambil', result);
});

module.exports.getFundingOptions = catchAsync(async (req, res) => {
  const result = await service.getFundingOptions(req.site.id, Number(req.query.amount) || 0);
  return ApiResponse.success(res, httpStatus.OK, 'Rekening sumber payment request berhasil diambil', result);
});

module.exports.getPaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.getPaymentRequestById(id(req), req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail payment request berhasil diambil', await view(doc, req));
});

module.exports.printPaymentRequest = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPaymentRequest(id(req), req.site.id, req.user);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.updatePaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.updatePaymentRequest(id(req), req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment request berhasil diubah', await view(doc, req));
});

module.exports.submitPaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.submitPaymentRequest(id(req), req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment request berhasil diajukan', await view(doc, req));
});

module.exports.approvePaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.approvePaymentRequest(id(req), req.site.id, req.user, req.body.note);
  return ApiResponse.success(res, httpStatus.OK, 'Payment request disetujui', await view(doc, req));
});

module.exports.rejectPaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.rejectPaymentRequest(id(req), req.site.id, req.user, req.body.reason);
  return ApiResponse.success(res, httpStatus.OK, 'Payment request ditolak', await view(doc, req));
});

module.exports.cancelPaymentRequest = catchAsync(async (req, res) => {
  const doc = await service.cancelPaymentRequest(id(req), req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment request dibatalkan', await view(doc, req));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPaymentRequestAttachments(id(req), req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await view(doc, req));
});

module.exports.getPaymentRequestActivity = catchAsync(async (req, res) => {
  const doc = await service.getPaymentRequestById(id(req), req.site.id);
  const log = await activity.listFor(req.site.id, ACTIVITY_DOC_TYPE.PAYMENT_REQUEST, doc._id);
  return ApiResponse.success(res, httpStatus.OK, 'Riwayat tindakan payment request', log);
});

module.exports.exportList = exportList('payments');

module.exports.exportDocument = exportDocument('payments', 'requestId');
