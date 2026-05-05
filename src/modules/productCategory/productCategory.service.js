const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { ProductCategory } = require('./productCategory.model');
const ApiError = require('../../utils/ApiError');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'categoryCode'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const createProductCategory = async (payload) => {
  const productCategory = await ProductCategory.create(payload);
  return productCategory;
};

const getProductCategories = async (
  siteId,
  { page = 1, limit = 10, search, isActive, sortBy = 'createdAt', sortOrder = 'desc' } = {}
) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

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
  Object.assign(productCategory, payload);
  await productCategory.save();
  return productCategory;
};

const deleteProductCategoryById = async (productCategoryId, siteId) => {
  const productCategory = await getProductCategoryById(productCategoryId, siteId);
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
