const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Tag } = require('./tag.model');
const ApiError = require('../../utils/ApiError');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Create a tag
 * @param {Object} payload
 * @returns {Promise<Tag>}
 */
const createTag = async (payload) => {
  const tag = await Tag.create(payload);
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

  const [data, total] = await Promise.all([Tag.find(filter).sort(sort).skip(skip).limit(limit), Tag.countDocuments(filter)]);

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
  Object.assign(tag, payload);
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

  const { Sale } = require('../sale/sale.model');
  const saleWithTag = await Sale.findOne({
    tags: toObjectId(tagId, 'tagId'),
    site: toObjectId(siteId, 'siteId'),
  });

  if (saleWithTag) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tag tidak bisa dihapus karena sudah digunakan pada data sale');
  }

  await tag.delete();
  return tag;
};

module.exports = {
  createTag,
  getTags,
  getTagById,
  updateTagById,
  deleteTagById,
};
