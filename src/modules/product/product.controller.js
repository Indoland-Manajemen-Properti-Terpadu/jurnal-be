const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const productService = require('./product.service');

module.exports.createProduct = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const product = await productService.createProduct(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Product created successfully', product);
});

module.exports.getProducts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, productType, isActive, sortBy, sortOrder } = req.query;
  const result = await productService.getProducts(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    productType,
    isActive: isActive !== undefined ? isActive === 'true' : undefined,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get products success', result);
});

module.exports.getProductDetail = catchAsync(async (req, res) => {
  const product = await productService.getProductById(req.params.productId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get product detail success', product);
});

module.exports.updateProduct = catchAsync(async (req, res) => {
  const product = await productService.updateProductById(req.params.productId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Product updated successfully', product);
});

module.exports.deleteProduct = catchAsync(async (req, res) => {
  const product = await productService.deleteProductById(req.params.productId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Product deleted successfully', product);
});
