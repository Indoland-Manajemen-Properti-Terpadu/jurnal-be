const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { PaymentTerm } = require('./paymentTerm.model');
const ApiError = require('../../utils/ApiError');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Create a payment term
 * @param {Object} payload
 * @returns {Promise<PaymentTerm>}
 */
const createPaymentTerm = async (payload) => {
  const paymentTerm = await PaymentTerm.create(payload);
  return paymentTerm;
};

/**
 * Get all payment terms by site
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getPaymentTerms = async (siteId, { page = 1, limit = 50, search, sortBy = 'createdAt', sortOrder = 'asc' } = {}) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.name = { $regex: escapedSearch, $options: 'i' };
  }

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    PaymentTerm.find(filter).sort(sort).skip(skip).limit(limit),
    PaymentTerm.countDocuments(filter),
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

/**
 * Get payment term by id
 * @param {string} paymentTermId
 * @param {string} siteId
 * @returns {Promise<PaymentTerm>}
 */
const getPaymentTermById = async (paymentTermId, siteId) => {
  const paymentTerm = await PaymentTerm.findOne({
    _id: toObjectId(paymentTermId, 'paymentTermId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!paymentTerm) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Payment term not found');
  }
  return paymentTerm;
};

/**
 * Update payment term by id
 * @param {string} paymentTermId
 * @param {Object} payload
 * @param {string} siteId
 * @returns {Promise<PaymentTerm>}
 */
const updatePaymentTermById = async (paymentTermId, payload, siteId) => {
  const paymentTerm = await getPaymentTermById(paymentTermId, siteId);
  Object.assign(paymentTerm, payload);
  await paymentTerm.save();
  return paymentTerm;
};

/**
 * Delete payment term by id
 * @param {string} paymentTermId
 * @param {string} siteId
 * @returns {Promise<PaymentTerm>}
 */
const deletePaymentTermById = async (paymentTermId, siteId) => {
  const paymentTerm = await getPaymentTermById(paymentTermId, siteId);
  await paymentTerm.delete();
  return paymentTerm;
};

module.exports = {
  createPaymentTerm,
  getPaymentTerms,
  getPaymentTermById,
  updatePaymentTermById,
  deletePaymentTermById,
};
