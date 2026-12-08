const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { PaymentTerm } = require('./paymentTerm.model');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { Sale } = require('../sale/sale.model');
const {
  applyLegacyDays,
  normalizePaymentTerm,
  buildSummary,
  optionAppliesTo,
  isGoodsCompatibleTerm,
  SIMPLE_TERM_FILTER,
  MECHANISM_FIELDS,
} = require('./paymentTerm.rules');
const { APPLIES_TO, BILLING_SPLIT, OPTION_CONTEXT } = require('./paymentTerm.constant');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');

const CASE_INSENSITIVE = { locale: 'en', strength: 2 };
const IN_USE_MESSAGE = 'Termin sudah dipakai, nonaktifkan saja';

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Documents that reference a payment term: purchase (PO/SPK, bills) and sales. */
const USAGE_SOURCES = [
  { model: PurchaseOrder, group: 'purchase' },
  { model: PurchaseBill, group: 'purchase' },
  { model: Sale, group: 'sale' },
];

/**
 * Count the documents (not deleted) that use each payment term.
 * @param {string} siteId
 * @param {Array<string|ObjectId>} termIds
 * @returns {Promise<Map<string, { purchase: number, sale: number, total: number }>>}
 */
const countUsage = async (siteId, termIds) => {
  const usage = new Map(termIds.map((id) => [String(id), { purchase: 0, sale: 0, total: 0 }]));
  if (!termIds.length) return usage;

  const match = {
    site: toObjectId(siteId, 'siteId'),
    paymentTerm: { $in: termIds.map((id) => toObjectId(id, 'paymentTermId')) },
    deleted: { $ne: true },
  };
  const results = await Promise.all(
    USAGE_SOURCES.map(({ model }) =>
      model.aggregate([{ $match: match }, { $group: { _id: '$paymentTerm', count: { $sum: 1 } } }])
    )
  );

  results.forEach((rows, index) => {
    const { group } = USAGE_SOURCES[index];
    rows.forEach((row) => {
      const entry = usage.get(String(row._id));
      if (entry) {
        entry[group] += row.count;
        entry.total += row.count;
      }
    });
  });
  return usage;
};

/** The term as JSON plus the table summary and its usage. */
const withMaintenance = (term) => ({
  ...term.toJSON(),
  ...(term.hasRetention
    ? {
        defaultMaintenanceDuration:
          term.defaultMaintenanceDuration == null ? term.defaultMaintenanceMonths : term.defaultMaintenanceDuration,
        defaultMaintenanceUnit: term.defaultMaintenanceUnit || 'month',
      }
    : {}),
});

const withUsage = (term, usage = { purchase: 0, sale: 0, total: 0 }) => ({
  ...withMaintenance(term),
  summary: buildSummary(term),
  usageCount: usage.total,
  usageBreakdown: { purchase: usage.purchase, sale: usage.sale },
  canDelete: usage.total === 0,
});

/**
 * Reject a name another term of the site already has (case-insensitive).
 * @param {ObjectId} site
 * @param {string} name
 * @param {string} [excludeId]
 */
const assertUniqueName = async (site, name, excludeId) => {
  const filter = { site, name: String(name).trim() };
  if (excludeId) filter._id = { $ne: excludeId };
  const existing = await PaymentTerm.findOne(filter).collation(CASE_INSENSITIVE);
  if (existing) {
    throw new ApiError(httpStatus.CONFLICT, `Nama termin "${existing.name}" sudah dipakai`);
  }
};

/** Normalize a whole term and throw 400 with all rule errors. */
const normalizeOrThrow = (input) => {
  const { value, errors } = normalizePaymentTerm(input);
  if (errors.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, errors.join('; '));
  }
  return value;
};

/**
 * Create a payment term
 * @param {Object} payload
 * @param {string} [userId]
 * @returns {Promise<Object>}
 */
const createPaymentTerm = async (payload, userId) => {
  const site = toObjectId(payload.site, 'siteId');
  const value = normalizeOrThrow(applyLegacyDays(payload));
  await assertUniqueName(site, value.name);
  const paymentTerm = await PaymentTerm.create({
    ...value,
    site,
    isDefault: false,
    createdBy: userId || null,
    updatedBy: userId || null,
  });
  return withUsage(paymentTerm);
};

/**
 * Get all payment terms by site, with the table summary and usage of each one
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getPaymentTerms = async (
  siteId,
  { page = 1, limit = 50, q, search, appliesTo, isActive, sortBy = 'createdAt', sortOrder = 'asc' } = {}
) => {
  const filter = { site: toObjectId(siteId, 'siteId') };

  const keyword = q || search;
  if (keyword) {
    filter.name = { $regex: escapeRegex(String(keyword)), $options: 'i' };
  }
  if (appliesTo) filter.appliesTo = appliesTo;
  if (isActive !== undefined) filter.isActive = isActive;

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [terms, total] = await Promise.all([
    PaymentTerm.find(filter).sort(sort).skip(skip).limit(limit),
    PaymentTerm.countDocuments(filter),
  ]);
  const usage = await countUsage(
    siteId,
    terms.map((term) => term._id)
  );

  return {
    data: terms.map((term) => withUsage(term, usage.get(String(term._id)))),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

/**
 * Active payment terms for a document dropdown. Terms for `both` show for goods and service.
 * @param {string} siteId
 * @param {string} [appliesTo] goods | service
 * @param {string} [context] `sale`: only simple terms (see SIMPLE_TERM_FILTER), due date worded from the invoice date
 * @returns {Promise<Object[]>}
 */
const getPaymentTermOptions = async (siteId, appliesTo, context) => {
  const filter = { site: toObjectId(siteId, 'siteId'), isActive: { $ne: false } };
  const types = optionAppliesTo(appliesTo);
  if (types) filter.appliesTo = { $in: types };
  if (context === OPTION_CONTEXT.SALE) Object.assign(filter, SIMPLE_TERM_FILTER);
  if (appliesTo === APPLIES_TO.GOODS && context !== OPTION_CONTEXT.SALE) {
    // Goods can retain part of a single bill; only splitting physical PO lines across terms is unsupported.
    filter.billingSplit = { $in: [BILLING_SPLIT.SINGLE, null] };
  }
  const terms = await PaymentTerm.find(filter).sort({ name: 1 }).collation(CASE_INSENSITIVE);
  return terms
    .filter((term) => appliesTo !== APPLIES_TO.GOODS || isGoodsCompatibleTerm(term))
    .map((term) => ({ ...withMaintenance(term), summary: buildSummary(term, context) }));
};

/**
 * Get the payment term document by id
 * @param {string} paymentTermId
 * @param {string} siteId
 * @returns {Promise<PaymentTerm>}
 */
const findPaymentTerm = async (paymentTermId, siteId) => {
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
 * Get payment term detail by id, with usage
 * @param {string} paymentTermId
 * @param {string} siteId
 * @returns {Promise<Object>}
 */
const getPaymentTermById = async (paymentTermId, siteId) => {
  const paymentTerm = await findPaymentTerm(paymentTermId, siteId);
  const usage = await countUsage(siteId, [paymentTerm._id]);
  return withUsage(paymentTerm, usage.get(String(paymentTerm._id)));
};

/**
 * Update payment term by id. A term already used by documents can still be changed; the documents keep their own values.
 * @param {string} paymentTermId
 * @param {Object} payload
 * @param {string} siteId
 * @param {string} [userId]
 * @returns {Promise<Object>}
 */
const updatePaymentTermById = async (paymentTermId, payload, siteId, userId) => {
  const paymentTerm = await findPaymentTerm(paymentTermId, siteId);
  const current = paymentTerm.toObject();
  // a term saved before the mechanism fields existed only has `days`
  if (current.defaultDueDays === null || current.defaultDueDays === undefined) current.defaultDueDays = current.days || 0;
  const merged = { ...current, ...applyLegacyDays(payload) };
  if (payload.defaultMaintenanceMonths !== undefined && payload.defaultMaintenanceDuration === undefined) {
    merged.defaultMaintenanceDuration = payload.defaultMaintenanceMonths;
    merged.defaultMaintenanceUnit = 'month';
  }
  const value = normalizeOrThrow(merged);

  if (payload.name !== undefined) await assertUniqueName(paymentTerm.site, value.name, paymentTerm._id);

  ['name', 'description', 'usageExample', 'isActive', ...MECHANISM_FIELDS].forEach((field) => {
    if (value[field] !== undefined) paymentTerm.set(field, value[field]);
  });
  paymentTerm.updatedBy = userId || null;
  await paymentTerm.save();
  return getPaymentTermById(paymentTerm._id, siteId);
};

/**
 * Activate or deactivate a payment term. Inactive terms leave the dropdown options but stay in the list and detail.
 * @param {string} paymentTermId
 * @param {boolean} isActive
 * @param {string} siteId
 * @param {string} [userId]
 * @returns {Promise<Object>}
 */
const setPaymentTermStatus = async (paymentTermId, isActive, siteId, userId) => {
  const paymentTerm = await findPaymentTerm(paymentTermId, siteId);
  paymentTerm.isActive = isActive;
  paymentTerm.updatedBy = userId || null;
  await paymentTerm.save();
  logger.info('Payment term status changed', { id: String(paymentTerm._id), site: siteId, isActive, userId });
  return getPaymentTermById(paymentTerm._id, siteId);
};

/**
 * Delete payment term by id. Only a term no document uses can be deleted; otherwise deactivate it.
 * @param {string} paymentTermId
 * @param {string} siteId
 * @param {string} [userId]
 * @returns {Promise<PaymentTerm>}
 */
const deletePaymentTermById = async (paymentTermId, siteId, userId) => {
  const paymentTerm = await findPaymentTerm(paymentTermId, siteId);
  const usage = await countUsage(siteId, [paymentTerm._id]);
  if (usage.get(String(paymentTerm._id)).total > 0) {
    throw new ApiError(httpStatus.CONFLICT, IN_USE_MESSAGE);
  }
  // mongoose-delete writes its argument to deletedBy (null without it)
  await paymentTerm.delete(userId || null);
  logger.info('Payment term deleted', { id: String(paymentTerm._id), site: siteId, userId });
  return paymentTerm;
};

module.exports = {
  countUsage,
  createPaymentTerm,
  getPaymentTerms,
  getPaymentTermOptions,
  getPaymentTermById,
  updatePaymentTermById,
  setPaymentTermStatus,
  deletePaymentTermById,
};
