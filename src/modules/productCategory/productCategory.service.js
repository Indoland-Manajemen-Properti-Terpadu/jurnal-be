const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { ProductCategory } = require('./productCategory.model');
const { Product } = require('../product/product.model');
const ApiError = require('../../utils/ApiError');
const { DUPLICATE_MESSAGES, exactTextMatcher, isSameText, inUseMessage } = require('../product/product.rules');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'categoryCode'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

/** Active category with the same name (ignoring case and surrounding spaces), excluding `excludeId`. */
const assertUniqueCategoryName = async (siteObjectId, name, excludeId = null, session = null) => {
  const query = { site: siteObjectId, name: exactTextMatcher(name) };
  if (excludeId) query._id = { $ne: excludeId };
  const duplicate = await ProductCategory.findOne(query).setOptions({ autopopulate: false }).select('name').session(session);
  if (duplicate) {
    throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.category(duplicate.name));
  }
};

/** Create a category, optionally inside the caller's import transaction. */
const createProductCategory = async (payload, session = null) => {
  await assertUniqueCategoryName(toObjectId(payload.site, 'siteId'), payload.name, null, session);
  const productCategory = session
    ? (await ProductCategory.create([payload], { session }))[0]
    : await ProductCategory.create(payload);
  return productCategory;
};

const getProductCategories = async (
  siteId,
  { page = 1, limit = 10, search, isActive, sortBy = 'createdAt', sortOrder = 'desc' } = {}
) => {
  // countDocuments does not run the model's find hooks, so deleted categories are excluded here explicitly.
  const filter = { site: toObjectId(siteId, 'siteId'), deleted: { $ne: true } };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { categoryCode: { $regex: escapedSearch, $options: 'i' } },
    ];
  }

  if (isActive !== undefined) {
    filter.isActive = isActive;
  }

  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const sort = { [safeSortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    ProductCategory.find(filter).sort(sort).skip(skip).limit(limit),
    ProductCategory.countDocuments(filter),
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

const getProductCategoryById = async (productCategoryId, siteId) => {
  const productCategory = await ProductCategory.findOne({
    _id: toObjectId(productCategoryId, 'productCategoryId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!productCategory) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Product category not found');
  }
  return productCategory;
};

const updateProductCategoryById = async (productCategoryId, payload, siteId) => {
  const productCategory = await getProductCategoryById(productCategoryId, siteId);
  if (payload.name !== undefined && !isSameText(payload.name, productCategory.name)) {
    await assertUniqueCategoryName(toObjectId(siteId, 'siteId'), payload.name, productCategory._id);
  }
  Object.assign(productCategory, payload);
  await productCategory.save();
  return productCategory;
};

const deleteProductCategoryById = async (productCategoryId, siteId) => {
  const productCategory = await getProductCategoryById(productCategoryId, siteId);

  const productCount = await Product.countDocuments({
    site: toObjectId(siteId, 'siteId'),
    productCategory: productCategory._id,
    deleted: { $ne: true },
  });
  if (productCount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, inUseMessage('Kategori', productCategory.name, productCount));
  }

  await productCategory.delete();
  return productCategory;
};

module.exports = {
  createProductCategory,
  getProductCategories,
  getProductCategoryById,
  updateProductCategoryById,
  deleteProductCategoryById,
};
