const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const taxService = require('./tax.service');

module.exports.createTax = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const tax = await taxService.createTax(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Tax created successfully', tax);
});

module.exports.getTaxes = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder } = req.query;
  const result = await taxService.getTaxes(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get taxes success', result);
});

module.exports.getTaxDetail = catchAsync(async (req, res) => {
  const tax = await taxService.getTaxById(req.params.taxId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get tax detail success', tax);
});

module.exports.updateTax = catchAsync(async (req, res) => {
  const tax = await taxService.updateTaxById(req.params.taxId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tax updated successfully', tax);
});

module.exports.deleteTax = catchAsync(async (req, res) => {
  const tax = await taxService.deleteTaxById(req.params.taxId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tax deleted successfully', tax);
});
