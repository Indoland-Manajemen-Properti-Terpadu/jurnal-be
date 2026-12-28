const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { exportDocument } = require('../purchase/purchase.document.controller');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchasePayment.service');
const { printPurchasePayment } = require('../purchase/purchase.print');

const id = (req) => req.params.paymentId;

module.exports.createPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.createPurchasePayment(req.body, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    doc.approvalRequired ? 'Draf payment voucher berhasil dibuat' : 'Payment voucher berhasil diterbitkan',
    await service.toView(doc, req.site.id, req.user)
  );
});

module.exports.createPurchasePaymentsByVendor = catchAsync(async (req, res) => {
  const docs = await service.createPurchasePaymentsByVendor(req.body, req.site.id, req.user.id);
  const payments = await Promise.all(docs.map((doc) => service.toView(doc, req.site.id, req.user)));
  const outcome = docs[0] && docs[0].approvalRequired ? 'draf payment voucher dibuat' : 'payment voucher diterbitkan';
  return ApiResponse.success(res, httpStatus.CREATED, `${payments.length} ${outcome}`, {
    payments,
  });
});

module.exports.getPurchasePayments = catchAsync(async (req, res) => {
  const result = await service.getPurchasePayments(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar payment voucher berhasil diambil', result);
});

module.exports.getPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.getPurchasePaymentById(id(req), req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail payment voucher berhasil diambil',
    await service.toView(doc, req.site.id, req.user)
  );
});

module.exports.updatePurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.updatePurchasePayment(id(req), req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment voucher berhasil diubah', await service.toView(doc, req.site.id));
});

const stateChange = (method, message) =>
  catchAsync(async (req, res) => {
    const doc = await service[method](id(req), req.site.id, req.user, req.body && (req.body.note || req.body.reason));
    return ApiResponse.success(res, httpStatus.OK, message, await service.toView(doc, req.site.id, req.user));
  });

module.exports.submitPurchasePayment = stateChange('submitPurchasePayment', 'Payment voucher diajukan');
module.exports.approvePurchasePayment = stateChange('approvePurchasePayment', 'Payment voucher disetujui');
module.exports.rejectPurchasePayment = stateChange('rejectPurchasePayment', 'Payment voucher ditolak');
module.exports.issuePurchasePayment = stateChange('issuePurchasePayment', 'Payment voucher diterbitkan');

module.exports.payPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.payPurchasePayment(id(req), req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Pembayaran berhasil dicatat dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.voidPurchasePayment = catchAsync(async (req, res) => {
  const doc = await service.voidPurchasePayment(id(req), req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Payment voucher berhasil dibatalkan',
    await service.toView(doc, req.site.id)
  );
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchasePaymentAttachments(id(req), req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await service.toView(doc, req.site.id));
});

module.exports.printPurchasePayment = catchAsync(async (req, res) => {
  const { buffer, filename } = await printPurchasePayment(id(req), req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.exportDocument = exportDocument('vouchers', 'paymentId');

module.exports.exportList = require('../purchase/purchase.list.controller').exportList('vouchers');
