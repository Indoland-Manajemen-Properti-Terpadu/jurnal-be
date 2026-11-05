const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Product } = require('./product.model');
const { Sale } = require('../sale/sale.model');
const ApiError = require('../../utils/ApiError');
const { assertPostableAccounts } = require('../account/account.hierarchy');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'sku'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const productAccountIds = (payload) => [
  payload.buyingInfo && payload.buyingInfo.purchaseAccount,
  payload.buyingInfo && payload.buyingInfo.accountPayable,
  payload.sellingInfo && payload.sellingInfo.salesAccount,
  payload.sellingInfo && payload.sellingInfo.accountReceivable,
  payload.inventoryInfo && payload.inventoryInfo.inventoryAccount,
];

const createProduct = async (payload) => {
  await assertPostableAccounts(productAccountIds(payload));
  const product = await Product.create(payload);
  return product;
};

const getProducts = async (
  siteId,
  { page = 1, limit = 10, search, hasExternalCode, sortBy = 'createdAt', sortOrder = 'desc' } = {}
) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [{ name: { $regex: escapedSearch, $options: 'i' } }, { sku: { $regex: escapedSearch, $options: 'i' } }];
  }

  if (hasExternalCode !== undefined) {
    if (String(hasExternalCode) === 'true') {
      filter.external_code = { $exists: true, $nin: [null, ''] };
    } else if (String(hasExternalCode) === 'false') {
      filter.$or = filter.$or || [];
      filter.$or.push({ external_code: { $exists: false } }, { external_code: null }, { external_code: '' });
    }
  }

  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const sort = { [safeSortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Product.find(filter).sort(sort).skip(skip).limit(limit),
    Product.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

const getProductById = async (productId, siteId, { populate = true } = {}) => {
  let query = Product.findOne({
    _id: toObjectId(productId, 'productId'),
    site: toObjectId(siteId, 'siteId'),
  });

  if (populate) {
    query = query.populate('sellingInfo.salesAccount').populate('sellingInfo.accountReceivable');
  }

  const product = await query;
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  }
  return product;
};

const updateProductById = async (productId, payload, siteId) => {
  const product = await getProductById(productId, siteId, { populate: false });
  await assertPostableAccounts(productAccountIds(payload));
  Object.assign(product, payload);
  await product.save();
  return getProductById(productId, siteId);
};

const deleteProductById = async (productId, siteId) => {
  const product = await getProductById(productId, siteId, { populate: false });

  const isUsedInSale = await Sale.exists({
    site: toObjectId(siteId, 'siteId'),
    'items.product': toObjectId(productId, 'productId'),
  });

  if (isUsedInSale) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Product cannot be deleted because it is already used in one or more sales');
  }

  await product.delete();
  return product;
};

module.exports = {
  createProduct,
  getProducts,
  getProductById,
  updateProductById,
  deleteProductById,
};
