const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const assetService = require('./asset.service');

module.exports.syncAssets = catchAsync(async (req, res) => {
  if (!req.site || !req.site.id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required (header x-site-id or query siteId)');
  }
  const result = await assetService.syncAssets(req.site.id, req.body.assets, req.body.full);
  return ApiResponse.success(res, httpStatus.OK, 'Assets synced successfully', result);
});

module.exports.getAssets = catchAsync(async (req, res) => {
  const result = await assetService.getAssets(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get assets success', result);
});

module.exports.getSummary = catchAsync(async (req, res) => {
  const result = await assetService.getSummary(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get asset summary success', result);
});

module.exports.getAssetDetail = catchAsync(async (req, res) => {
  const asset = await assetService.getAssetById(req.params.assetId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get asset detail success', asset);
});

module.exports.getAssetSchedule = catchAsync(async (req, res) => {
  const asset = await assetService.getAssetById(req.params.assetId, req.site.id);
  const { id, code, name, depreciationMethod, usefulLifeYears, residualValue, monthlyEstimate, schedule } = asset;
  return ApiResponse.success(res, httpStatus.OK, 'Get asset schedule success', {
    id,
    code,
    name,
    depreciationMethod,
    usefulLifeYears,
    residualValue,
    monthlyEstimate,
    schedule,
  });
});
