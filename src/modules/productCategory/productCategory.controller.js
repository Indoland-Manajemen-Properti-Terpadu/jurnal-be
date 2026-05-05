const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const productCategoryService = require('./productCategory.service');

module.exports.createProductCategory = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const productCategory = await productCategoryService.createProductCategory(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Product category created successfully', productCategory);
});

module.exports.getProductCategories = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, isActive, sortBy, sortOrder } = req.query;
  const result = await productCategoryService.getProductCategories(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    isActive: isActive !== undefined ? isActive === 'true' : undefined,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get product categories success', result);
});

module.exports.getProductCategoryDetail = catchAsync(async (req, res) => {
  const productCategory = await productCategoryService.getProductCategoryById(req.params.productCategoryId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get product category detail success', productCategory);
});

module.exports.updateProductCategory = catchAsync(async (req, res) => {
  const productCategory = await productCategoryService.updateProductCategoryById(
    req.params.productCategoryId,
    req.body,
    req.site.id
  );
  return ApiResponse.success(res, httpStatus.OK, 'Product category updated successfully', productCategory);
});

module.exports.deleteProductCategory = catchAsync(async (req, res) => {
  const productCategory = await productCategoryService.deleteProductCategoryById(req.params.productCategoryId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Product category deleted successfully', productCategory);
});
