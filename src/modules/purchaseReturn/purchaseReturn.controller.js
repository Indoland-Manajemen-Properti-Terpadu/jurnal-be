const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseReturn.service');
const settingService = require('../setting/setting.service');
const companyProfileService = require('../companyProfile/companyProfile.service');
const { buildReturnDetail } = require('./purchaseReturn.export.calc');
const builders = require('../purchase/purchase.list.export');

const CONTENT_TYPE = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
};

module.exports.createPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.createPurchaseReturn(req.body, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Retur pembelian berhasil dibuat',
    await service.toView(doc, req.site.id)
  );
});

module.exports.getPurchaseReturns = catchAsync(async (req, res) => {
  const result = await service.getPurchaseReturns(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar retur pembelian berhasil diambil', result);
});

module.exports.previewPurchaseReturn = catchAsync(async (req, res) => {
  const preview = await service.previewPurchaseReturn(req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau retur pembelian berhasil dihitung', preview);
});

module.exports.getPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.getPurchaseReturnById(req.params.returnId, req.site.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Detail retur pembelian berhasil diambil',
    await service.toView(doc, req.site.id)
  );
});

module.exports.updatePurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.updatePurchaseReturn(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur pembelian berhasil diubah', await service.toView(doc, req.site.id));
});

module.exports.postPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.postPurchaseReturn(req.params.returnId, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Retur pembelian berhasil diposting dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.voidPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.voidPurchaseReturn(req.params.returnId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Retur pembelian berhasil dibatalkan',
    await service.toView(doc, req.site.id)
  );
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addPurchaseReturnAttachments(req.params.returnId, req.files, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await service.toView(doc, req.site.id));
});

module.exports.refundPurchaseReturn = catchAsync(async (req, res) => {
  const doc = await service.refundPurchaseReturn(req.params.returnId, req.body, req.site.id, req.user);
  return ApiResponse.success(
    res,
    httpStatus.OK,
    'Refund retur berhasil dicatat dan dijurnal',
    await service.toView(doc, req.site.id)
  );
});

module.exports.exportReturnsList = require('../purchase/purchase.list.controller').exportList('returns');

module.exports.exportReturnDetail = catchAsync(async (req, res) => {
  const format = req.query.format || 'xlsx';
  const [doc, precision, company] = await Promise.all([
    service.getPurchaseReturnById(req.params.returnId, req.site.id),
    settingService.getDecimalPrecision(req.site.id),
    companyProfileService.getCompanyForDocuments(req.site.id),
  ]);
  const report = buildReturnDetail(await service.toView(doc, req.site.id, { includeJournals: false }), { precision });
  const render = { xlsx: builders.toXlsx, csv: builders.toCsv, pdf: builders.toPdf }[format];
  const buffer = await render(report, company);
  res.set({
    'Content-Type': CONTENT_TYPE[format],
    'Content-Disposition': `attachment; filename="${report.filename}.${format}"`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
