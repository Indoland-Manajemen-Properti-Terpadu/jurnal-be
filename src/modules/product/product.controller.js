const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { removeFile } = require('../../utils/multer');
const productService = require('./product.service');
const stockQueryService = require('../stock/stock.query.service');

module.exports.createProduct = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.site.id,
  };
  console.log('Payload:', payload); // Log the payload to check its contents

  if (req.file) {
    payload.image = req.file.path;
  }
  const product = await productService.createProduct(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Product created successfully', product);
});

module.exports.getProducts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, hasExternalCode, productType, sortBy, sortOrder } = req.query;
  const result = await productService.getProducts(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    hasExternalCode,
    productType,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get products success', result);
});

module.exports.getProductStock = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Stok produk per gudang',
    await stockQueryService.getProductStock(req.site.id, req.params.productId)
  )
);

module.exports.getProductAccounts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const accounts = await productService.getProductAccountOptions(siteId, req.query.type, { search: req.query.search });
  return ApiResponse.success(res, httpStatus.OK, 'Get product accounts success', accounts);
});

module.exports.getProductDetail = catchAsync(async (req, res) => {
  const product = await productService.getProductById(req.params.productId, req.site.id);
  // locks Lacak stok and Satuan dasar on the screen while a stock opname counts the product
  const countingOpname = await productService.getCountingOpname(req.site.id, product._id);
  return ApiResponse.success(res, httpStatus.OK, 'Get product detail success', { ...product.toJSON(), countingOpname });
});

module.exports.updateProduct = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
  };
  const existingProduct = await productService.getProductById(req.params.productId, req.site.id, { populate: false });

  if (req.file) {
    payload.image = req.file.path;
    // Delete old image if it exists
    if (existingProduct.image) {
      removeFile(existingProduct.image);
    }
  }

  const product = await productService.updateProductById(req.params.productId, payload, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Product updated successfully', product);
});

module.exports.deleteProduct = catchAsync(async (req, res) => {
  const product = await productService.getProductById(req.params.productId, req.site.id, { populate: false });

  // Delete image file if it exists
  if (product.image) {
    removeFile(product.image);
  }

  await productService.deleteProductById(req.params.productId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Product deleted successfully', product);
});
