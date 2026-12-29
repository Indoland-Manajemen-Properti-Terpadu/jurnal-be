const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Tag } = require('./tag.model');
const ApiError = require('../../utils/ApiError');
const { Product } = require('../product/product.model');
const { Sale } = require('../sale/sale.model');
const { normalizeTagName, tagKey } = require('../product/product.tags');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const assertTagNameAvailable = async (siteId, name, excludeId = null) => {
  const normalized = normalizeTagName(name);
  if (!normalized || normalized.length > 40 || normalized.includes(',')) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Nama tag wajib diisi, maksimal 40 karakter, dan tidak boleh mengandung koma'
    );
  }
  const filter = { site: siteId, name: { $regex: `^${escapeRegex(normalized)}$`, $options: 'i' } };
  if (excludeId) filter._id = { $ne: excludeId };
  if (await Tag.exists(filter)) throw new ApiError(httpStatus.CONFLICT, 'Nama tag sudah digunakan');
  return normalized;
};

/**
 * Create a tag
 * @param {Object} payload
 * @returns {Promise<Tag>}
 */
const createTag = async (payload) => {
  const name = await assertTagNameAvailable(payload.site, payload.name);
  const tag = await Tag.create({ ...payload, name, nameKey: tagKey(name) });
  return tag;
};

/**
 * Get all tags by site
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getTags = async (siteId, { page = 1, limit = 10, search, sortBy = 'createdAt', sortOrder = 'desc' } = {}) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.name = { $regex: escapedSearch, $options: 'i' };
  }

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [tags, total] = await Promise.all([Tag.find(filter).sort(sort).skip(skip).limit(limit), Tag.countDocuments(filter)]);
  const data = await Promise.all(
    tags.map(async (tag) => ({
      ...tag.toJSON(),
      productUsageCount: await Product.countDocuments({ site: filter.site, tags: tag._id, deleted: { $ne: true } }),
    }))
  );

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

/**
 * Get tag by id
 * @param {string} tagId
 * @param {string} siteId
 * @returns {Promise<Tag>}
 */
const getTagById = async (tagId, siteId) => {
  const tag = await Tag.findOne({
    _id: toObjectId(tagId, 'tagId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!tag) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Tag not found');
  }
  return tag;
};

/**
 * Update tag by id
 * @param {string} tagId
 * @param {Object} payload
 * @param {string} siteId
 * @returns {Promise<Tag>}
 */
const updateTagById = async (tagId, payload, siteId) => {
  const tag = await getTagById(tagId, siteId);
  const changes = { ...payload };
  if (payload.name !== undefined) {
    changes.name = await assertTagNameAvailable(siteId, payload.name, tag._id);
    changes.nameKey = tagKey(changes.name);
  }
  Object.assign(tag, changes);
  await tag.save();
  return tag;
};

/**
 * Delete tag by id
 * @param {string} tagId
 * @param {string} siteId
 * @returns {Promise<Tag>}
 */
const deleteTagById = async (tagId, siteId) => {
  const tag = await getTagById(tagId, siteId);

  const saleWithTag = await Sale.findOne({
    tags: toObjectId(tagId, 'tagId'),
    site: toObjectId(siteId, 'siteId'),
  });

  if (saleWithTag) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tag tidak bisa dihapus karena sudah digunakan pada data sale');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await Product.updateMany(
      { site: toObjectId(siteId, 'siteId'), tags: tag._id },
      { $pull: { tags: tag._id } },
      { session }
    );
    tag.$session(session);
    await tag.delete();
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
  return tag;
};

module.exports = {
  createTag,
  getTags,
  getTagById,
  updateTagById,
  deleteTagById,
};
