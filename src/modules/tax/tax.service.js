const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Tax } = require('./tax.model');
const { Account } = require('../account/account.model');
const { assertUniqueName } = require('../settingsImport/settingsImport.unique');
const ApiError = require('../../utils/ApiError');
const settingService = require('../setting/setting.service');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { changedTaxAccountIds, forbiddenTaxAccountMessage } = require('./tax.rules');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'rate'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

/**
 * Reject a new sales / purchase account in a category a tax must not post to (see tax.rules.js).
 * @param {Object} payload
 * @param {Object} [current] stored tax, its unchanged accounts are not checked again
 * @returns {Promise<void>}
 */
const assertTaxAccountCategories = async (payload, current = null, session = null) => {
  const ids = changedTaxAccountIds(payload, current);
  if (ids.length === 0) return;
  const accounts = await Account.find({ _id: { $in: ids } })
    .setOptions({ autopopulate: false })
    .select('name accountNumber category')
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
    .session(session)
    .lean();
  const message = forbiddenTaxAccountMessage(accounts);
  if (message) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

/** Create a tax through the same account guards for forms and transactional imports. */
const createTax = async (payload, session = null) => {
  await assertUniqueName(Tax, payload.site, payload.name, session);
  await assertPostableAccounts([payload.salesAccount, payload.purchaseAccount], { session });
  await assertTaxAccountCategories(payload, null, session);
  const tax = session ? (await Tax.create([payload], { session }))[0] : await Tax.create(payload);
  return tax;
};

/**
 * Find the PPN tax with the given rate, or create it for an external app (proapps lease invoices).
 * A new tax posts to the account mapped as "sales_tax_payable" (PPN keluaran): the same account that
 * createSale falls back to when a tax has no sales account. Taxes have no receivable account;
 * the receivable stays on the product / "accounts_receivable" mapping.
 * @param {string} siteId
 * @param {Object} data
 * @param {number} data.rate
 * @param {string} [data.name]
 * @returns {Promise<{ tax: Tax, created: boolean }>}
 */
const ensureTax = async (siteId, { rate, name }) => {
  const site = toObjectId(siteId, 'siteId');

  const existing = await Tax.findOne({ site, rate, name: { $regex: /ppn|vat/i } }).setOptions({ autopopulate: false });
  if (existing) return { tax: existing, created: false };

  let mapping = null;
  try {
    mapping = await settingService.getAccountMappingByKey(siteId, 'sales_tax_payable');
  } catch (error) {
    if (error.statusCode !== httpStatus.NOT_FOUND) throw error;
  }
  const salesAccount = mapping && mapping.account && (mapping.account._id || mapping.account);
  if (!salesAccount) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Akun PPN Keluaran (sales_tax_payable) belum diatur di pengaturan pemetaan akun, sehingga pajak tidak dapat dibuat'
    );
  }

  const tax = await Tax.create({
    site,
    name: name || `PPN ${rate}%`,
    taxType: 'ppn',
    rate,
    description: 'Dibuat otomatis oleh integrasi proapps (invoice sewa)',
    salesAccount,
  });
  return { tax, created: true };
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
  await assertPostableAccounts([payload.salesAccount, payload.purchaseAccount]);
  await assertTaxAccountCategories(payload, tax);
  Object.assign(tax, payload);
  await tax.save();
  return tax;
};

const deleteTaxById = async (taxId, siteId) => {
  const tax = await getTaxById(taxId, siteId);
  await tax.delete();
  // accounts must not keep a default tax that no longer exists
  await Account.updateMany({ site: siteId, defaultTax: tax._id }, { $set: { defaultTax: null } });
  return tax;
};

module.exports = {
  createTax,
  ensureTax,
  getTaxes,
  getTaxById,
  updateTaxById,
  deleteTaxById,
};
