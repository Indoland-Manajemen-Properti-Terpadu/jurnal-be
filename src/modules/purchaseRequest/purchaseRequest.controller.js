const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { withApprovalView } = require('../purchase/purchase.common');
const service = require('./purchaseRequest.service');

module.exports.createPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseRequest(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Purchase request berhasil dibuat', doc);
});

module.exports.getPurchaseRequests = catchAsync(async (req, res) => {
  const result = await service.getPurchaseRequests(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar purchase request berhasil diambil', result);
});

module.exports.getPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseRequestById(req.params.requestId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail purchase request berhasil diambil',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.updatePurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseRequest(req.params.requestId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Purchase request berhasil diubah', doc);
});

module.exports.submitPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.submitPurchaseRequest(req.params.requestId, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase request berhasil diajukan',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.approvePurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.approvePurchaseRequest(req.params.requestId, req.site.id, req.user, req.body.note);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase request berhasil disetujui',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.rejectPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.rejectPurchaseRequest(req.params.requestId, req.site.id, req.user, req.body.reason);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Purchase request berhasil ditolak',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.setQuotations = catchAsync(async (req, res) => {
  const doc = await service.setQuotations(req.params.requestId, req.body.quotations, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penawaran vendor berhasil disimpan', doc);
});

module.exports.selectQuotation = catchAsync(async (req, res) => {
  const doc = await service.selectQuotation(req.params.requestId, req.body.quotationId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Vendor berhasil dipilih', doc);
});

module.exports.cancelPurchaseRequest = catchAsync(async (req, res) => {
  const doc = await service.cancelPurchaseRequest(req.params.requestId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Purchase request berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseRequestAttachments(req.params.requestId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});
