const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { PaymentMethod } = require('./paymentMethod.model');
const { Account } = require('../account/account.model');
const { assertUniqueName } = require('../settingsImport/settingsImport.unique');
const ApiError = require('../../utils/ApiError');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { normalizePaymentAccounts, paymentAccountErrors } = require('./paymentMethod.accounts');

/** Validate the supplied payment account references against the site's chart of accounts. */
const assertPaymentAccounts = async (payload, site, method = payload, session = null) => {
  const ids = [payload.defaultAccount, payload.feeAccount].filter(Boolean);
  if (!ids.length) return;
  await assertPostableAccounts(ids, { session });
  const accounts = await Account.find({ _id: { $in: ids }, site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
    .session(session)
    .lean();
  const errors = paymentAccountErrors(payload, accounts, site, method);
  if (errors.length) throw new ApiError(httpStatus.BAD_REQUEST, errors.join('; '));
};

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Create a payment method
 * @param {Object} payload
 * @returns {Promise<PaymentMethod>}
 */
const createPaymentMethod = async (payload, session = null) => {
  await assertUniqueName(PaymentMethod, payload.site, payload.name, session);
  const normalized = normalizePaymentAccounts(payload);
  await assertPaymentAccounts(normalized, payload.site, normalized, session);
  const pm = session ? (await PaymentMethod.create([normalized], { session }))[0] : await PaymentMethod.create(normalized);
  return pm;
};

/**
 * Get all payment methods by site
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getPaymentMethods = async (
  siteId,
  { page = 1, limit = 50, search, external_id: externalId, sortBy = 'createdAt', sortOrder = 'asc' } = {}
) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.name = { $regex: escapedSearch, $options: 'i' };
  }

  if (externalId) {
    filter.external_id = externalId;
  }

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    PaymentMethod.find(filter).sort(sort).skip(skip).limit(limit),
    PaymentMethod.countDocuments(filter),
  ]);

  return {
    data,
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

/**
 * Get payment method by id
 * @param {string} paymentMethodId
 * @param {string} siteId
 * @returns {Promise<PaymentMethod>}
 */
const getPaymentMethodById = async (paymentMethodId, siteId) => {
  const pm = await PaymentMethod.findOne({
    _id: toObjectId(paymentMethodId, 'paymentMethodId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!pm) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Payment method not found');
  }
  return pm;
};

/**
 * Update payment method by id
 * @param {string} paymentMethodId
 * @param {Object} payload
 * @param {string} siteId
 * @returns {Promise<PaymentMethod>}
 */
const updatePaymentMethodById = async (paymentMethodId, payload, siteId) => {
  const pm = await getPaymentMethodById(paymentMethodId, siteId);
  const normalized = normalizePaymentAccounts(payload, pm);
  await assertPaymentAccounts(normalized, siteId, {
    external_id: normalized.external_id === undefined ? pm.external_id : normalized.external_id,
  });
  Object.assign(pm, normalized);
  await pm.save();
  return pm;
};

/**
 * Delete payment method by id
 * @param {string} paymentMethodId
 * @param {string} siteId
 * @returns {Promise<PaymentMethod>}
 */
const deletePaymentMethodById = async (paymentMethodId, siteId) => {
  const pm = await getPaymentMethodById(paymentMethodId, siteId);
  if (String(pm.external_id) === '999' || pm.name === 'Installment') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment method Installment cannot be deleted');
  }
  await pm.delete();
  return pm;
};

module.exports = {
  createPaymentMethod,
  getPaymentMethods,
  getPaymentMethodById,
  updatePaymentMethodById,
  deletePaymentMethodById,
};
