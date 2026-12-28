const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseDashboard.service');

module.exports.getSummary = catchAsync(async (req, res) => {
  const result = await service.getSummary(req.site.id, req.user, undefined, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Ringkasan pembelian', result);
});

module.exports.getActions = catchAsync(async (req, res) => {
  const result = await service.getActions(req.site.id, req.user, undefined, req.query.targetType, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Tindakan pembelian yang menunggu', result);
});

module.exports.getChain = catchAsync(async (req, res) => {
  const result = await service.getChain(req.site.id, req.query);
  if (!result) throw new ApiError(httpStatus.NOT_FOUND, 'Dokumen tidak ditemukan');
  return ApiResponse.success(res, httpStatus.OK, 'Alur dokumen pembelian', result);
});

module.exports.getConfig = catchAsync(async (req, res) => {
  const result = await service.getConfig(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pengaturan pembelian', result);
});
