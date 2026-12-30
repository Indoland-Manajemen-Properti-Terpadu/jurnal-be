const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const common = require('../purchase/purchase.common');
const { Contact } = require('../contact/contact.model');
const { Tag } = require('../tag/tag.model');
const { Product } = require('../product/product.model');
const { assertActivePaymentTerm } = require('../paymentTerm/paymentTerm.guard');
const { priceQuote, isCustomerContact, resolveDiscount, startOfJakartaDay } = require('../saleQuote/saleQuote.logic');
const { rateSaleItems } = require('./sale.taxes');

/**
 * Helpers shared by the pre-invoice sale documents (quote, order): they carry the same customer, items,
 * discount and totals, so the rules for them live once.
 */

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Customer, payment term and tags must belong to the site, and the customer must not be only a supplier/employee.
 * `currentTermId` is the term the document already holds (on update): it is not checked for being active.
 */
const assertReferences = async (data, site, currentTermId) => {
  if (data.customer) {
    const contact = await Contact.findOne({ _id: data.customer, site }, 'contactType');
    if (!contact) throw new ApiError(httpStatus.NOT_FOUND, 'Pelanggan tidak ditemukan');
    if (!isCustomerContact(contact)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Kontak yang dipilih bukan pelanggan (hanya supplier atau karyawan)');
    }
  }
  await assertActivePaymentTerm(data.paymentTerm, site, currentTermId);
  const tags = [...new Set((data.tags || []).map(String))];
  if (tags.length > 0 && (await Tag.countDocuments({ _id: { $in: tags }, site, deleted: { $ne: true } })) !== tags.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ada tag yang tidak ditemukan');
  }
};

/**
 * Items with amount, tax and discount share, plus the document totals. `common.withTaxRates` gives percent,
 * the calculation wants a fraction.
 */
/** Products of a sales document must exist and not be deleted (the shared check also accepts deleted ones). */
const assertLiveProducts = async (items, site) => {
  const ids = [...new Set(items.map((i) => String(i.product)).filter(Boolean))];
  if (ids.length > 0 && (await Product.countDocuments({ _id: { $in: ids }, site, deleted: { $ne: true } })) !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ada produk yang tidak ditemukan');
  }
};

const priceDocument = async (data, site, precision) => {
  await assertLiveProducts(data.items, site);
  await common.assertItemReferences(data.items, site);
  const legacyRated = await common.withTaxRates(data.items, site);
  const configured = await rateSaleItems(data.items, site);
  const rated = legacyRated.map((item, index) => ({
    ...item,
    taxRate: (item.taxRate || 0) / 100,
    ...(configured && Array.isArray(configured[index].taxes) && { taxes: configured[index].taxes }),
  }));
  const { items, ...totals } = priceQuote({ ...data, items: rated }, precision);
  // `taxRate` was only needed for the calculation
  return { items: items.map(({ taxRate, ...item }) => item), ...totals };
};

const cleanItems = (items) =>
  items.map((i) => ({ ...i, product: i.product || null, tax: i.tax || null, description: i.description || '' }));

/** The lines of a stored document in the shape `priceDocument` takes (ids instead of populated documents). */
const storedItems = (doc) =>
  doc.items.map((i) => ({
    product: idOf(i.product),
    description: i.description,
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    tax: idOf(i.tax),
    ...(Array.isArray(i.taxes) && i.taxes.length > 0 && { taxes: i.taxes.map(idOf) }),
  }));

/** `to` may not fall on an earlier Jakarta day than `from`. @throws {ApiError} 400 with `message` */
const assertNotBefore = (from, to, message) => {
  if (startOfJakartaDay(to) < startOfJakartaDay(from)) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

/** `resolveDiscount` with its error as a 400. */
const resolveDiscountOrFail = (data, stored) => {
  try {
    return resolveDiscount(data, stored);
  } catch (error) {
    if (error.code === 'INVALID_DISCOUNT') throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/**
 * Run `fn(session)` in a MongoDB transaction, retried as a whole on transient write conflicts (two requests that
 * touch the same document, e.g. the shared number counter or the quote being turned into an order). `fn` must
 * have no side effects outside the session.
 * @template T
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} fn
 * @returns {Promise<T>}
 */
const runInTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

/** Filters every sale document list shares: customer, number or customer-name search, transaction date range. */
const baseListFilter = async (site, query) => {
  const base = { site };
  if (query.customer) base.customer = query.customer;
  if (query.search) {
    const text = common.numberSearch(query.search, 'x').x;
    const customers = await Contact.find({ site, $or: [{ displayName: text }, { companyName: text }] })
      .setOptions({ autopopulate: false })
      .select('_id');
    base.$or = [{ transactionNumber: text }, { customer: { $in: customers.map((c) => c._id) } }];
  }
  if (!query.search && (query.startDate || query.endDate)) {
    base.transactionDate = {};
    if (query.startDate) base.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) {
      const until = new Date(query.endDate);
      until.setUTCDate(until.getUTCDate() + 1);
      base.transactionDate.$lt = until;
    }
  }
  return base;
};

module.exports = {
  idOf,
  assertReferences,
  priceDocument,
  cleanItems,
  storedItems,
  assertNotBefore,
  resolveDiscountOrFail,
  runInTransaction,
  baseListFilter,
};
