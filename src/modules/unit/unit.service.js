const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Unit } = require('./unit.model');
const ApiError = require('../../utils/ApiError');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'description'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const createUnit = async (payload) => {
  const existing = await Unit.findOne({ site: payload.site, name: { $eq: String(payload.name) } });
  if (existing) {
    throw new ApiError(httpStatus.CONFLICT, 'Unit with this name already exists');
  }
  const unit = await Unit.create(payload);
  return unit;
};

const getUnits = async (siteId, { page = 1, limit = 10, search, sortBy = 'createdAt', sortOrder = 'desc' } = {}) => {
  const filter = { site: toObjectId(siteId, 'siteId') };
  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { description: { $regex: escapedSearch, $options: 'i' } },
    ];
  }

  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const sort = { [safeSortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Unit.find(filter).sort(sort).skip(skip).limit(limit),
    Unit.countDocuments(filter),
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

const getUnitById = async (unitId, siteId) => {
  const unit = await Unit.findOne({ _id: toObjectId(unitId, 'unitId'), site: toObjectId(siteId, 'siteId') });
  if (!unit) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Unit not found');
  }
  return unit;
};

const updateUnitById = async (unitId, payload, siteId) => {
  const unit = await getUnitById(unitId, siteId);

  if (payload.name && payload.name !== unit.name) {
    const existing = await Unit.findOne({ site: toObjectId(siteId, 'siteId'), name: { $eq: String(payload.name) } });
    if (existing) {
      throw new ApiError(httpStatus.CONFLICT, 'Unit with this name already exists');
    }
  }

  Object.assign(unit, payload);
  await unit.save();
  return unit;
};

const deleteUnitById = async (unitId, siteId) => {
  const unit = await getUnitById(unitId, siteId);
  await unit.delete();
  return unit;
};

module.exports = {
  createUnit,
  getUnits,
  getUnitById,
  updateUnitById,
  deleteUnitById,
};
