const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { withApprovalView } = require('../purchase/purchase.common');
const service = require('./purchasePayment.service');
const { printPurchasePayment } = require('../purchase/purchase.print');

module.exports.createPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.createPurchasePayment(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Payment voucher berhasil dibuat', doc);
});

module.exports.getPurchasePayments = catchAsync(async (req, res) => {
  const result = await service.getPurchasePayments(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar payment voucher berhasil diambil', result);
});

module.exports.getPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.getPurchasePaymentById(req.params.paymentId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail payment voucher berhasil diambil',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.updatePurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.updatePurchasePayment(req.params.paymentId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment voucher berhasil diubah', doc);
});

module.exports.submitPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.submitPurchasePayment(req.params.paymentId, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Payment voucher berhasil diajukan',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.approvePurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.approvePurchasePayment(req.params.paymentId, req.site.id, req.user, req.body.note);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Payment voucher berhasil disetujui',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.rejectPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.rejectPurchasePayment(req.params.paymentId, req.site.id, req.user, req.body.reason);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Payment voucher berhasil ditolak',
    await withApprovalView(doc, req.user, req.site.id)
  );
});

module.exports.payPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.payPurchasePayment(req.params.paymentId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Payment voucher berhasil dibayar dan dijurnal', doc);
});

module.exports.voidPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.voidPurchasePayment(req.params.paymentId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment voucher berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchasePaymentAttachments(req.params.paymentId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});

module.exports.printPurchasePayment = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchasePayment(req.params.paymentId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
