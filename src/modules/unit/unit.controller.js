const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const unitService = require('./unit.service');

module.exports.createUnit = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const unit = await unitService.createUnit(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Unit created successfully', unit);
});

module.exports.getUnits = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder } = req.query;
  const result = await unitService.getUnits(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get units success', result);
});

module.exports.getUnitDetail = catchAsync(async (req, res) => {
  const unit = await unitService.getUnitById(req.params.unitId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get unit detail success', unit);
});

module.exports.updateUnit = catchAsync(async (req, res) => {
  const unit = await unitService.updateUnitById(req.params.unitId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Unit updated successfully', unit);
});

module.exports.deleteUnit = catchAsync(async (req, res) => {
  const unit = await unitService.deleteUnitById(req.params.unitId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Unit deleted successfully', unit);
});
