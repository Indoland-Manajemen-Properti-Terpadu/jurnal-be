const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./cashAdvance.service');
const { PAYMENT_REQUEST_KIND } = require('../purchasePayment/paymentRequest.constant');

module.exports.create = catchAsync(async (req, res) => {
  const data = await service.createDraft(req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Cash Advance berhasil dibuat', data);
});
module.exports.list = catchAsync(async (req, res) => {
  const data = await service.getList(req.site.id, req.query, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar Cash Advance berhasil diambil', data);
});
module.exports.get = catchAsync(async (req, res) => {
  const data = await service.getDetail(req.params.advanceId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance berhasil diambil', data);
});
module.exports.update = catchAsync(async (req, res) => {
  const data = await service.updateDraft(req.params.advanceId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance berhasil diperbarui', data);
});
module.exports.submit = catchAsync(async (req, res) => {
  const data = await service.submit(req.params.advanceId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance diajukan untuk verifikasi', data);
});
module.exports.verify = catchAsync(async (req, res) => {
  const data = await service.verify(req.params.advanceId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance disetujui', data);
});
module.exports.returnForCorrection = catchAsync(async (req, res) => {
  const data = await service.returnForCorrection(req.params.advanceId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance dikembalikan', data);
});
module.exports.cancel = catchAsync(async (req, res) => {
  const data = await service.cancel(req.params.advanceId, req.body.reason, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance dibatalkan', data);
});
module.exports.createPayoutRequest = catchAsync(async (req, res) => {
  const data = await service.createPaymentRequest(req.params.advanceId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'PR pencairan Cash Advance berhasil dibuat', data);
});
module.exports.createReimbursementRequest = catchAsync(async (req, res) => {
  const data = await service.createPaymentRequest(
    req.params.advanceId,
    req.body,
    req.site.id,
    req.user,
    PAYMENT_REQUEST_KIND.REIMBURSEMENT
  );
  return ApiResponse.success(res, httpStatus.CREATED, 'PR penggantian karyawan berhasil dibuat', data);
});
module.exports.refund = catchAsync(async (req, res) => {
  const data = await service.recordRefund(req.params.advanceId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.CREATED, 'Pengembalian dana berhasil dicatat', data);
});
module.exports.close = catchAsync(async (req, res) => {
  const data = await service.close(req.params.advanceId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance selesai', data);
});
module.exports.eligibleForExpense = catchAsync(async (req, res) => {
  const data = await service.eligibleForExpense(req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Cash Advance tersedia untuk Biaya', data);
});
