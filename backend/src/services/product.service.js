const httpStatus = require("http-status");
const { Product } = require("../models");
const ApiError = require("../utils/ApiError");

const getProducts = async (filter, options) => {
  const products = await Product.paginate(filter, options);

  return products;
};

const getProductById = async (id) => {
  return Product.findById(id);
};

/**
 * Update user by id
 * @param {productId} productId
 * @param {Object} updateBody
 * @returns {Promise<Product>}
 */

const updateProductById = async (productId, updateBody) => {
  const product = await getProductById(productId);
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  }
  Object.assign(product, updateBody);
  await product.save();
  return product;
};

module.exports = {
  getProducts,
  getProductById,
  updateProductById
};
