const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { Sale } = require('./sale.model');
const { SALE_STATUS } = require('./sale.constant');
const { Product } = require('../product/product.model');
const { Contact } = require('../contact/contact.model');
const saleService = require('./sale.service');
const { recurringKey, buildRecurringSale, summarizeBatch } = require('./sale.recurring');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/** The customer already has a live invoice (draft or issued) for this charge and period. */
const alreadyBilled = (site, customerId, key) =>
  Sale.exists({ site, customer: customerId, deleted: false, status: { $ne: SALE_STATUS.VOID }, recurringKey: key });

/**
 * Tagihan Rutin Massal: one draft invoice per customer for the same charge (a product) and period. A customer
 * billed for that period already is skipped; one that fails does not stop the others. The drafts are checked and
 * issued afterwards like any other draft.
 * @param {Object} data - `{ product, period, transactionDate, dueDate, unitPrice, customers: [id] }`
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<{summary: Object, results: Array}>}
 */
const createRecurringInvoices = async (data, site, userId) => {
  const product = await Product.findOne({ _id: data.product, site }).setOptions({ autopopulate: false });
  if (!product) throw new ApiError(httpStatus.BAD_REQUEST, 'Jenis tagihan (produk) tidak ditemukan');
  if (!(product.sellingInfo && product.sellingInfo.isSold)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Produk ini tidak dijual, jadi tidak bisa ditagihkan');
  }

  const customers = await Contact.find({ _id: { $in: data.customers }, site })
    .setOptions({ autopopulate: false })
    .select('displayName emails contactType');
  const byId = new Map(customers.map((c) => [String(c._id), c]));

  const batch = {
    productId: product.id,
    productName: product.name,
    tax: idOf(product.sellingInfo.salesTax),
    period: data.period,
    unitPrice: data.unitPrice,
    transactionDate: data.transactionDate,
    dueDate: data.dueDate,
  };
  const key = recurringKey(product.id, data.period);

  const results = [];
  // one at a time on purpose: each invoice takes the next number of the sequence
  /* eslint-disable no-restricted-syntax, no-await-in-loop */
  for (const customerId of data.customers) {
    const contact = byId.get(String(customerId));
    const name = contact ? contact.displayName : String(customerId);
    if (!contact) {
      results.push({ customer: String(customerId), name, status: 'failed', message: 'Pelanggan tidak ditemukan' });
    } else if (key && (await alreadyBilled(site, contact._id, key))) {
      results.push({
        customer: String(customerId),
        name,
        status: 'skipped',
        message: `Sudah ditagih untuk periode ${data.period}`,
      });
    } else {
      try {
        const sale = await saleService.createSale(
          buildRecurringSale(batch, { id: contact.id, emails: contact.emails }, site),
          userId
        );
        results.push({
          customer: String(customerId),
          name,
          status: 'created',
          saleId: sale.id,
          transactionNumber: sale.transactionNumber,
        });
      } catch (error) {
        results.push({ customer: String(customerId), name, status: 'failed', message: error.message });
      }
    }
  }

  /* eslint-enable no-restricted-syntax, no-await-in-loop */

  const summary = summarizeBatch(results);
  logger.info('Tagihan rutin massal dibuat', { product: product.id, period: data.period, ...summary, by: userId });
  return { summary, results };
};

module.exports = { createRecurringInvoices };
