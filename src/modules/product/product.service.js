const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { StockOpname } = require('../stock/stockOpname.model');
const { Product } = require('./product.model');
const { Tag } = require('../tag/tag.model');
const { Sale } = require('../sale/sale.model');
const ApiError = require('../../utils/ApiError');
const { assertPostableAccounts, accountFlags } = require('../account/account.hierarchy');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { PRODUCT_ACCOUNT_RULES, getAccountsToCheck, findCategoryViolations } = require('./product.accounts');
const {
  preserveProductUnits,
  DUPLICATE_MESSAGES,
  exactTextMatcher,
  needsUniqueCheck,
  normalizeText,
  productTypeFilter,
  productTypeViolation,
} = require('./product.rules');
const { parseProductTags, tagKey } = require('./product.tags');

const ALLOWED_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'sku'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const productAccountIds = (payload) => [
  payload.buyingInfo && payload.buyingInfo.purchaseAccount,
  payload.buyingInfo && payload.buyingInfo.accountPayable,
  payload.sellingInfo && payload.sellingInfo.salesAccount,
  payload.sellingInfo && payload.sellingInfo.accountReceivable,
  payload.inventoryInfo && payload.inventoryInfo.inventoryAccount,
];

const resolveProductTags = async (names, siteId, session) => {
  return parseProductTags(names).reduce(async (pending, name) => {
    const ids = await pending;
    const key = tagKey(name);
    let tag = await Tag.findOne({ site: siteId, name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } })
      .setOptions({ autopopulate: false })
      .session(session);
    if (!tag) {
      [tag] = await Tag.create([{ site: siteId, name, nameKey: key }], { session });
    }
    return [...ids, tag._id];
  }, Promise.resolve([]));
};

/**
 * Sales / purchase / inventory account must come from a matching category (revenue / cost & expense / inventory).
 * Only accounts that changed compared to `existing` are checked.
 */
const assertProductAccountCategories = async (payload, existing, session = null) => {
  const checks = getAccountsToCheck(payload, existing);
  if (checks.length === 0) return;
  const accounts = await Account.find({ _id: { $in: checks.map((c) => c.accountId) } })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
    .session(session)
    .lean();
  const errors = findCategoryViolations(checks, accounts);
  if (errors.length > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, errors.join('; '));
  }
};

/**
 * Accounts that can be chosen as the sales / purchase / inventory account of a product (postable, right category).
 */
const getProductAccountOptions = async (siteId, type, { search } = {}) => {
  const rule = PRODUCT_ACCOUNT_RULES[type];
  const categories = await CategoryAccount.find({ categoryID: { $in: rule.categories } }, { _id: 1 }).lean();
  const query = {
    site: toObjectId(siteId, 'siteId'),
    isArchived: { $ne: true },
    category: { $in: categories.map((c) => c._id) },
    level: { $ne: 'header' },
    'subAccount.0': { $exists: false },
  };
  if (search) {
    const escaped = escapeRegex(String(search));
    query.$or = [{ name: { $regex: escaped, $options: 'i' } }, { accountNumber: { $regex: escaped, $options: 'i' } }];
  }
  const accounts = await Account.find(query)
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
    .sort({ accountNumber: 1 })
    .lean();
  return accounts.map((account) => ({
    id: account._id.toString(),
    name: account.name,
    accountNumber: account.accountNumber,
    category: account.category && { categoryID: account.category.categoryID, name: account.category.name },
    isContra: account.isContra,
    ...accountFlags(account),
  }));
};

/**
 * SKU and name must be unique per site among active products (ignoring case and surrounding spaces).
 * On edit only changed values are checked, so products that already share a value can still be edited.
 */
const assertUniqueProductFields = async (siteObjectId, payload, existing = null, session = null) => {
  const excludeId = existing ? existing._id : null;
  const findDuplicate = (field, value) => {
    const query = { site: siteObjectId, [field]: exactTextMatcher(value) };
    if (excludeId) query._id = { $ne: excludeId };
    return Product.findOne(query).setOptions({ autopopulate: false }).select('name sku').session(session).lean();
  };

  if (needsUniqueCheck(payload.sku, existing ? existing.sku : undefined)) {
    const duplicate = await findDuplicate('sku', payload.sku);
    if (duplicate) {
      throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.sku(normalizeText(payload.sku), duplicate.name));
    }
  }

  if (needsUniqueCheck(payload.name, existing ? existing.name : undefined)) {
    const duplicate = await findDuplicate('name', payload.name);
    if (duplicate) {
      throw new ApiError(httpStatus.CONFLICT, DUPLICATE_MESSAGES.productName(normalizeText(payload.name)));
    }
  }
};

/** Empty SKU means "generate one" (the model's pre-validate hook), also when it is cleared on edit. */
const normalizeSkuPayload = (payload) => {
  if (!Object.prototype.hasOwnProperty.call(payload, 'sku')) return payload;
  return { ...payload, sku: normalizeText(payload.sku) };
};

const assertValidProductType = (payload, existing = null) => {
  const message = productTypeViolation(payload, existing);
  if (message) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

const saveProduct = async (product, session = null) => {
  try {
    await product.save(session ? { session } : undefined);
  } catch (error) {
    // Two requests with the same SKU at the same time: the unique index catches the second one.
    if (error && error.code === 11000 && error.keyPattern && error.keyPattern.sku) {
      throw new ApiError(httpStatus.CONFLICT, `SKU "${product.sku}" sudah dipakai produk lain. Gunakan SKU yang berbeda`);
    }
    throw error;
  }
  return product;
};

/** Create a product through the same rules as the form, optionally within a batch import transaction. */
const createProduct = async (rawPayload, session = null) => {
  const payload = normalizeSkuPayload(rawPayload);
  assertValidProductType(payload);
  await assertPostableAccounts(productAccountIds(payload), { session });
  await assertProductAccountCategories(payload, null, session);
  await assertUniqueProductFields(toObjectId(payload.site, 'siteId'), payload, null, session);
  if (payload.tags === undefined) return saveProduct(new Product(payload), session);
  const ownSession = !session;
  const activeSession = session || (await mongoose.startSession());
  try {
    if (ownSession) activeSession.startTransaction();
    payload.tags = await resolveProductTags(payload.tags, payload.site, activeSession);
    const product = await saveProduct(new Product(payload), activeSession);
    // Await before the session ends: the document carries the session, so an unawaited populate ran on an ended session.
    await product.populate('tags');
    if (ownSession) await activeSession.commitTransaction();
    return product;
  } catch (error) {
    if (ownSession) await activeSession.abortTransaction();
    throw error;
  } finally {
    if (ownSession) await activeSession.endSession();
  }
};

const getProducts = async (
  siteId,
  { page = 1, limit = 10, search, hasExternalCode, productType, tag, sortBy = 'createdAt', sortOrder = 'desc' } = {}
) => {
  // countDocuments does not run the model's find hooks, so deleted products are excluded here explicitly.
  const filter = { site: toObjectId(siteId, 'siteId'), deleted: { $ne: true } };

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [{ name: { $regex: escapedSearch, $options: 'i' } }, { sku: { $regex: escapedSearch, $options: 'i' } }];
  }

  if (productType) {
    filter.productType = productTypeFilter(productType);
  }

  if (tag) filter.tags = { $in: Array.isArray(tag) ? tag : [tag] };

  if (hasExternalCode !== undefined) {
    if (String(hasExternalCode) === 'true') {
      filter.external_code = { $exists: true, $nin: [null, ''] };
    } else if (String(hasExternalCode) === 'false') {
      filter.$or = filter.$or || [];
      filter.$or.push({ external_code: { $exists: false } }, { external_code: null }, { external_code: '' });
    }
  }

  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const sort = { [safeSortBy]: sortOrder === 'asc' ? 1 : -1 };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Product.find(filter).sort(sort).skip(skip).limit(limit),
    Product.countDocuments(filter),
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

const getProductById = async (productId, siteId, { populate = true } = {}) => {
  let query = Product.findOne({
    _id: toObjectId(productId, 'productId'),
    site: toObjectId(siteId, 'siteId'),
  });

  if (populate) {
    query = query.populate('sellingInfo.salesAccount').populate('sellingInfo.accountReceivable');
  }

  const product = await query;
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  }
  return product;
};

/**
 * Whether the stock tracking or the base unit of a product is changed, while a stock opname is counting it.
 * Changing them in the middle of a count would make the counted quantities mean something else.
 */
/** The opname that is counting the product (counting or waiting for approval), `{ id, number }`, or null. */
const getCountingOpname = async (siteId, productId) => {
  const opname = await StockOpname.findOne({
    site: toObjectId(siteId, 'siteId'),
    status: { $in: ['counting', 'pending_approval'] },
    'lines.product': productId,
  })
    .select('number')
    .lean();
  return opname ? { id: String(opname._id), number: opname.number } : null;
};

const assertNotBeingCounted = async (siteId, product, payload) => {
  const tracked = payload.inventoryInfo && payload.inventoryInfo.isTracked;
  const trackingChanged =
    tracked !== undefined && !!tracked !== !!(product.inventoryInfo && product.inventoryInfo.isTracked);
  const unitChanged = payload.unit !== undefined && String(payload.unit || '') !== String(product.unit || '');
  if (!trackingChanged && !unitChanged) return;
  const opname = await getCountingOpname(siteId, product._id);
  if (opname) throw new ApiError(httpStatus.CONFLICT, `Produk sedang dihitung di ${opname.number}`);
};

const updateProductById = async (productId, rawPayload, siteId) => {
  const product = await getProductById(productId, siteId, { populate: false });
  const payload = preserveProductUnits(normalizeSkuPayload(rawPayload), product);
  assertValidProductType(payload, product);
  await assertPostableAccounts(productAccountIds(payload));
  await assertProductAccountCategories(payload, product);
  await assertUniqueProductFields(toObjectId(siteId, 'siteId'), payload, product);
  await assertNotBeingCounted(siteId, product, payload);
  if (payload.tags === undefined) {
    Object.assign(product, payload);
    await saveProduct(product);
  } else {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      payload.tags = await resolveProductTags(payload.tags, siteId, session);
      Object.assign(product, payload);
      await saveProduct(product, session);
      await session.commitTransaction();
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  }
  return getProductById(productId, siteId);
};

const deleteProductById = async (productId, siteId) => {
  const product = await getProductById(productId, siteId, { populate: false });

  const isUsedInSale = await Sale.exists({
    site: toObjectId(siteId, 'siteId'),
    'items.product': toObjectId(productId, 'productId'),
  });

  if (isUsedInSale) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Product cannot be deleted because it is already used in one or more sales');
  }

  await product.delete();
  return product;
};

module.exports = {
  getCountingOpname,
  createProduct,
  getProducts,
  getProductById,
  updateProductById,
  deleteProductById,
  getProductAccountOptions,
};
