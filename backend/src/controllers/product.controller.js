const catchAsync = require('../utils/catchAsync');
const { unitService, productService } = require('../services');
const httpStatus = require('http-status');
const pick = require('../utils/pick');

const getProducts = catchAsync(async (req, res) => {
  // const filter = { ...pick(req.query, ['isIPL', 'isUtility', 'isOther', ]), site: req.site.id };
  const filter = pick(req.query, ['isIPL', 'isUtility', 'isOther', ]);
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const products = await productService.getProducts(filter, options);

  res.send(httpStatus.OK, products)
});

const getProductById = catchAsync(async (req, res) => {
  const product = await productService.getProductById(req.params.productId);
  res.send(httpStatus.OK, product)
});

const updateProduct = catchAsync(async (req, res) => {
  console.log('masuk sini')
  const product = await productService.updateProductById(req.params.productId, req.body);
  res.send(httpStatus.OK, product)
});

module.exports = {
  getProducts,
  getProductById,
  updateProduct,
};
