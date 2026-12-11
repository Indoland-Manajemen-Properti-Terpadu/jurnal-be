const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Unit } = require('./unit.model');
const { Product } = require('../product/product.model');
const ApiError = require('../../utils/ApiError');
const { DUPLICATE_MESSAGES, exactTextMatcher, isSameText, inUseMessage } = require('../product/product.rules');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'description'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

/** Active unit with the same name (ignoring case and surrounding spaces), excluding `excludeId`. */
const assertUniqueUnitName = async (siteObjectId, name, excludeId = null) => {
  const query = { site: siteObjectId, name: exactTextMatcher(name) };
  if (excludeId) query._id = { $ne: excludeId };
  const duplicate = await Unit.findOne(query).setOptions({ autopopulate: false }).select('name');
  if (duplicate) {
    throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.unit(duplicate.name));
  }
};

/** Soft-deleted unit with exactly this name: it still holds the unique (site, name) index. */
const findDeletedUnitByName = (siteObjectId, name) =>
  Unit.collection.findOne({ site: siteObjectId, name: String(name).trim(), deleted: true });

const saveUnit = async (unit) => {
  try {
    await unit.save();
  } catch (error) {
    if (error && error.code === 11000) {
      throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.unit(unit.name));
    }
    throw error;
  }
  return unit;
};

const createUnit = async (payload) => {
  const siteObjectId = toObjectId(payload.site, 'siteId');
  const name = String(payload.name).trim();
  await assertUniqueUnitName(siteObjectId, name);

  // A unit with this name was deleted before: bring it back instead of hitting the unique index.
  const deleted = await findDeletedUnitByName(siteObjectId, name);
  if (deleted) {
    const unit = Unit.hydrate(deleted);
    unit.description = payload.description === undefined ? null : payload.description;
    await unit.restore(); // also saves the new description
    return Unit.findById(unit._id);
  }

  return saveUnit(new Unit({ ...payload, name }));
};

const getUnits = async (siteId, { page = 1, limit = 10, search, sortBy = 'createdAt', sortOrder = 'desc' } = {}) => {
  // countDocuments does not run the model's find hooks, so deleted units are excluded here explicitly.
  const filter = { site: toObjectId(siteId, 'siteId'), deleted: { $ne: true } };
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

  if (payload.name !== undefined && !isSameText(payload.name, unit.name)) {
    const siteObjectId = toObjectId(siteId, 'siteId');
    await assertUniqueUnitName(siteObjectId, payload.name, unit._id);
    if (await findDeletedUnitByName(siteObjectId, payload.name)) {
      throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.unitDeleted(String(payload.name).trim()));
    }
  }

  Object.assign(unit, payload);
  return saveUnit(unit);
};

const deleteUnitById = async (unitId, siteId) => {
  const unit = await getUnitById(unitId, siteId);

  const productCount = await Product.countDocuments({
    site: toObjectId(siteId, 'siteId'),
    unit: unit._id,
    deleted: { $ne: true },
  });
  if (productCount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, inUseMessage('Satuan', unit.name, productCount));
  }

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
