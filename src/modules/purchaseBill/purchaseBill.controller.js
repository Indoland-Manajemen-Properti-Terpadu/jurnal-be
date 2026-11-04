const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseBill.service');
const report = require('./purchaseBill.report');
const credit = require('./purchaseBill.credit');

module.exports.createPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseBill(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Tagihan vendor berhasil dibuat', doc);
});

module.exports.getPurchaseBills = catchAsync(async (req, res) => {
  const result = await service.getPurchaseBills(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar tagihan vendor berhasil diambil', result);
});

module.exports.getPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseBillById(req.params.billId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail tagihan vendor berhasil diambil', doc);
});

module.exports.updatePurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseBill(req.params.billId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tagihan vendor berhasil diubah', doc);
});

module.exports.verifyPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.verifyPurchaseBill(req.params.billId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Tagihan vendor berhasil diverifikasi dan dijurnal', doc);
});

module.exports.voidPurchaseBill = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseBill(req.params.billId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tagihan vendor berhasil dibatalkan', doc);
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseBillAttachments(req.params.billId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', doc);
});

module.exports.getPayablesBySupplier = catchAsync(async (req, res) => {
  const result = await report.getPayablesBySupplier(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Laporan hutang per vendor berhasil diambil', result);
});

module.exports.exportPayablesBySupplier = catchAsync(async (req, res) => {
  const buffer = await report.exportPayablesBySupplier(req.site.id, req.query);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename=hutang-per-vendor.xlsx',
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.getVendorCredits = catchAsync(async (req, res) => {
  const result = await credit.getVendorCredits(req.site.id, req.query.vendor);
  return ApiResponse.success(res, httpStatus.OK, 'Kredit vendor berhasil diambil', result);
});

module.exports.applyCredit = catchAsync(async (req, res) => {
  const doc = await credit.applyCredit(req.params.billId, req.body, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Kredit vendor berhasil dialokasikan ke tagihan', doc);
});

module.exports.unapplyCredit = catchAsync(async (req, res) => {
  const doc = await credit.unapplyCredit(req.params.billId, req.params.applicationId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Alokasi kredit vendor berhasil dibatalkan', doc);
});
