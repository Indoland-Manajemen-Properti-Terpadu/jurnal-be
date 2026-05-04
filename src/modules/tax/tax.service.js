const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Tax } = require('./tax.model');
const ApiError = require('../../utils/ApiError');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'rate'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const createTax = async (payload) => {
  const tax = await Tax.create(payload);
  return tax;
};

const getTaxes = async (siteId, { page = 1, limit = 10, search, sortBy = 'createdAt', sortOrder = 'desc' } = {}) => {
  const filter = { site: toObjectId(siteId, 'siteId') };
  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [{ name: { $regex: escapedSearch, $options: 'i' } }, { taxCode: { $regex: escapedSearch, $options: 'i' } }];
  }

  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const sort = { [safeSortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Tax.find(filter).setOptions({ autopopulate: false }).sort(sort).skip(skip).limit(limit),
    Tax.countDocuments(filter),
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

const getTaxById = async (taxId, siteId) => {
  const tax = await Tax.findOne({ _id: toObjectId(taxId, 'taxId'), site: toObjectId(siteId, 'siteId') });
  if (!tax) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Tax not found');
  }
  return tax;
};

const updateTaxById = async (taxId, payload, siteId) => {
  const tax = await getTaxById(taxId, siteId);
  Object.assign(tax, payload);
  await tax.save();
  return tax;
};

const deleteTaxById = async (taxId, siteId) => {
  const tax = await getTaxById(taxId, siteId);
  await tax.delete();
  return tax;
};

module.exports = {
  createTax,
  getTaxes,
  getTaxById,
  updateTaxById,
  deleteTaxById,
};
