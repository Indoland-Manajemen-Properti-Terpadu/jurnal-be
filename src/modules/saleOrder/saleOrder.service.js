const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { SaleOrder } = require('./saleOrder.model');
const { ORDER_STATUS, ORDER_ACTION } = require('./saleOrder.constant');
const { assertTransition, tabFilter, summarize, getDisplayStatus } = require('./saleOrder.logic');
const { buildUpdateSet, jakartaToday, addDays } = require('../saleQuote/saleQuote.logic');
const { SaleQuote } = require('../saleQuote/saleQuote.model');
const { QUOTE_STATUS } = require('../saleQuote/saleQuote.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { renderDocument, toPdfBuffer } = require('../purchase/purchase.print');
const {
  resolveRecipients,
  RESEND_MIN_SECONDS,
  resendWaitSeconds,
  emailFailureStatus,
} = require('../saleQuote/saleQuote.email');
const { describeEmailError } = require('../sale/sale.email');
const { assertEmailConfigured } = require('../sale/saleDocument.email');
const { attachRefs } = require('../sale/saleDocument.refs');
const { buildOrderDocument } = require('./saleOrder.print');
const { buildOrderEmail } = require('./saleOrder.email');
const settingService = require('../setting/setting.service');
const {
  idOf,
  assertReferences,
  priceDocument,
  cleanItems,
  storedItems,
  assertNotBefore,
  resolveDiscountOrFail,
  runInTransaction,
  baseListFilter,
} = require('../sale/saleDocument.common');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'targetDate', 'total'];
const DUPLICATE_KEY = 11000;
const TARGET_MESSAGE = 'Target selesai tidak boleh sebelum tanggal pesanan';
const CHANGED_MESSAGE = 'Status pesanan sudah berubah, muat ulang halaman';
const APP_TIMEZONE = 'Asia/Jakarta';

const getSaleOrderById = async (orderId, site, { session } = {}) => {
  const doc = await SaleOrder.findOne({ _id: orderId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Pesanan tidak ditemukan');
  return doc;
};

/** Order as the API returns it: the document plus the status shown to users and the decimal places of amounts. */
const present = (doc, precision) => ({ ...doc.toJSON(), displayStatus: getDisplayStatus(doc), precision });

/**
 * Give the presented orders `quote` and `sale` as `{ id, transactionNumber }` instead of bare ids, so the page can show
 * the numbers without another request. One query per kind for all the orders; the invoice model is read lazily.
 * @param {Array<Object>} orders - presented orders
 * @returns {Promise<Array<Object>>}
 */
const withLinkedNumbers = async (orders) => {
  const idsOf = (field) => [...new Set(orders.filter((order) => order[field]).map((order) => String(order[field])))];
  const numbers = (Model, ids) =>
    ids.length === 0
      ? []
      : Model.find({ _id: { $in: ids } }, { transactionNumber: 1 })
          .setOptions({ autopopulate: false })
          .lean();
  const [quotes, sales] = await Promise.all([
    numbers(SaleQuote, idsOf('quote')),
    numbers(mongoose.models.Sale, idsOf('sale')),
  ]);
  return attachRefs(attachRefs(orders, 'quote', quotes), 'sale', sales);
};

/** One order for the API, with its links as `{ id, transactionNumber }` like in the list, so a page can swap it in. */
const presentOne = async (doc, precision) => (await withLinkedNumbers([present(doc, precision)]))[0];

/** Turn a logic error (`INVALID_STATUS`) into a 400. */
const guardTransition = (doc, action) => {
  try {
    assertTransition(doc, action);
  } catch (error) {
    if (error.code === 'INVALID_STATUS') throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/**
 * Create an order as a draft, inside `session` when the caller has a transaction (an order made from a quote links
 * the quote in the same transaction). The number comes from Settings > Penomoran Dokumen unless `data` gives one.
 */
const insertOrder = async (data, priced, site, userId, session, extra = {}) => {
  const transactionNumber = data.transactionNumber || (await generatePurchaseNumber(site, 'saleOrder', { session }));
  const { items: _items, ...header } = data;
  const [doc] = await SaleOrder.create(
    [
      {
        ...header,
        ...priced,
        ...extra,
        site,
        paymentTerm: data.paymentTerm || null,
        transactionNumber,
        status: ORDER_STATUS.DRAFT,
        createdBy: userId,
        updatedBy: userId,
      },
    ],
    { session }
  );
  return doc;
};

/** Validate and price a new order's data; returns the priced fields. */
const prepare = async (data, site) => {
  if (data.targetDate) assertNotBefore(data.transactionDate, data.targetDate, TARGET_MESSAGE);
  await assertReferences(data, site);
  const precision = await settingService.getDecimalPrecision(site);
  const priced = await priceDocument({ ...data, items: cleanItems(data.items) }, site, precision);
  return { priced, precision };
};

const createSaleOrder = async (data, site, userId) => {
  const { priced, precision } = await prepare(data, site);
  try {
    const doc = await runInTransaction((session) => insertOrder(data, priced, site, userId, session));
    logger.info('Pesanan dibuat', { id: doc.id, transactionNumber: doc.transactionNumber });
    return presentOne(doc, precision);
  } catch (error) {
    if (error.code === DUPLICATE_KEY) throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor pesanan sudah dipakai');
    throw error;
  }
};

/** Document data of a stored quote or order, to make a new document from it. */
const copyOf = (doc) => ({
  customer: idOf(doc.customer),
  paymentTerm: idOf(doc.paymentTerm),
  tags: doc.tags.map(idOf),
  unitTower: doc.unitTower,
  customerRefNumber: doc.customerRefNumber,
  deliveryAddress: doc.deliveryAddress,
  isPriceIncludeTax: doc.isPriceIncludeTax,
  discountType: doc.discountType,
  discountValue: doc.discountValue,
  terms: doc.terms,
  message: doc.message,
  memo: doc.memo,
  items: storedItems(doc),
});

/**
 * Make an order from an accepted quote that has no active order. The order and the link on the quote are written in
 * one transaction; the quote is claimed with a conditional update, so two requests for the same quote cannot both win.
 */
const createSaleOrderFromQuote = async (quoteId, data, site, userId) => {
  const quote = await SaleQuote.findOne({ _id: quoteId, site });
  if (!quote) throw new ApiError(httpStatus.NOT_FOUND, 'Penawaran tidak ditemukan');
  if (quote.status !== QUOTE_STATUS.ACCEPTED) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya penawaran yang diterima yang bisa dibuat pesanan');
  }
  if (quote.order) throw new ApiError(httpStatus.CONFLICT, 'Penawaran ini sudah dibuat pesanan');

  // no target given (the quote has none): the same default as the order form, the order date
  const today = jakartaToday();
  const orderData = { ...copyOf(quote), transactionDate: today, targetDate: data.targetDate || today };
  const { priced, precision } = await prepare(orderData, site);

  try {
    const doc = await runInTransaction(async (session) => {
      const created = await insertOrder(orderData, priced, site, userId, session, { quote: quote._id });
      const claimed = await SaleQuote.findOneAndUpdate(
        { _id: quote._id, site, deleted: false, status: QUOTE_STATUS.ACCEPTED, order: null },
        { $set: { order: created._id } },
        { session }
      );
      if (!claimed) throw new ApiError(httpStatus.CONFLICT, 'Penawaran ini sudah dibuat pesanan atau statusnya berubah');
      return created;
    });
    logger.info('Pesanan dibuat dari penawaran', { id: doc.id, quote: quote.id, by: userId });
    return presentOne(doc, precision);
  } catch (error) {
    if (error.code === DUPLICATE_KEY) throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor pesanan sudah dipakai');
    throw error;
  }
};

/** List with filters and pagination. `summary` covers every order matching the filters except tab and status. */
const getSaleOrders = async (site, query = {}) => {
  const base = baseListFilter(site, query);
  const narrowing = [];
  if (query.tab) narrowing.push(tabFilter(query.tab));
  if (query.status) narrowing.push({ status: query.status });
  const filter = narrowing.length > 0 ? { $and: [base, ...narrowing] } : base;

  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const [page, allMatching, precision] = await Promise.all([
    SaleOrder.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true }),
    SaleOrder.find(base, 'status total').lean(),
    settingService.getDecimalPrecision(site),
  ]);
  return {
    ...page,
    results: await withLinkedNumbers(page.results.map((doc) => present(doc, precision))),
    summary: summarize(allMatching),
    precision,
  };
};

const getSaleOrderDetail = async (orderId, site) => {
  const [doc, precision] = await Promise.all([getSaleOrderById(orderId, site), settingService.getDecimalPrecision(site)]);
  return presentOne(doc, precision);
};

/** Update an open order (draft, waiting or confirmed); the totals are calculated again. */
const updateSaleOrder = async (orderId, data, site, userId) => {
  const doc = await getSaleOrderById(orderId, site);
  guardTransition(doc, ORDER_ACTION.UPDATE);

  const transactionDate = data.transactionDate || doc.transactionDate;
  const targetDate = data.targetDate !== undefined ? data.targetDate : doc.targetDate;
  if (targetDate) assertNotBefore(transactionDate, targetDate, TARGET_MESSAGE);
  await assertReferences(data, site);

  const { items, ...rest } = data;
  const source = items ? cleanItems(items) : storedItems(doc);
  const discount = resolveDiscountOrFail(data, doc);
  const precision = await settingService.getDecimalPrecision(site);
  const priced = await priceDocument(
    { items: source, isPriceIncludeTax: data.isPriceIncludeTax ?? doc.isPriceIncludeTax, ...discount },
    site,
    precision
  );

  const updated = await SaleOrder.findOneAndUpdate(
    { _id: orderId, site, deleted: false, status: doc.status },
    { $set: buildUpdateSet({ ...rest, ...discount }, priced, userId) },
    { new: true }
  );
  if (!updated) throw new ApiError(httpStatus.CONFLICT, CHANGED_MESSAGE);
  return presentOne(updated, precision);
};

/**
 * Move an order to `to` only if it is still in the status we checked, so two racing requests (confirm and cancel)
 * cannot both win: the loser gets 409.
 */
const transition = async (orderId, action, to, fields, site, userId) => {
  const doc = await getSaleOrderById(orderId, site);
  guardTransition(doc, action);
  const updated = await SaleOrder.findOneAndUpdate(
    { _id: orderId, site, deleted: false, status: doc.status },
    { $set: { ...fields, status: to, updatedBy: userId } },
    { new: true }
  );
  if (!updated) throw new ApiError(httpStatus.CONFLICT, CHANGED_MESSAGE);
  logger.info('Status pesanan berubah', { id: updated.id, action, by: userId });
  return presentOne(updated, await settingService.getDecimalPrecision(site));
};

/** @returns {Promise<{buffer: Buffer, filename: string}>} */
const printSaleOrder = async (orderId, site) => {
  const [doc, precision] = await Promise.all([getSaleOrderById(orderId, site), settingService.getDecimalPrecision(site)]);
  const html = renderDocument(buildOrderDocument(doc, precision));
  // numbers can hold `/` (SO/2026/11/0001), which does not belong in a file name
  const filename = `pesanan-${doc.transactionNumber.replace(/[^\w.-]+/g, '-')}.pdf`;
  return { buffer: await toPdfBuffer(html), filename };
};

/** Email the order PDF to `recipients`. Throws on any failure; the callers decide whether that is fatal. */
const emailOrder = async (orderId, recipients, message, site) => {
  const [doc, precision, pdf] = await Promise.all([
    getSaleOrderById(orderId, site),
    settingService.getDecimalPrecision(site),
    printSaleOrder(orderId, site),
  ]);
  const customerName = (doc.customer && (doc.customer.displayName || doc.customer.companyName)) || '';
  const { subject, text } = buildOrderEmail({ order: doc, customerName, precision, message });
  // loaded on first use: it opens an SMTP connection check when imported
  // eslint-disable-next-line global-require
  const emailService = require('../../services/email.service');
  await emailService.sendEmail(recipients, subject, text, {
    attachments: [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }],
  });
};

/**
 * Mark a draft as sent (waiting for the customer's confirmation) and, when recipients are given, email the order PDF
 * to them. The email is best effort: the order is already sent, so a mail problem is reported in `emailSent` /
 * `emailError`, not raised. Without a working mail server the request is refused before the status changes.
 */
const sendSaleOrder = async (orderId, { emails, message } = {}, site, userId) => {
  const recipients = resolveRecipients(emails);
  if (recipients.length > 0) assertEmailConfigured();
  const note = (message || '').trim();
  const order = await transition(
    orderId,
    ORDER_ACTION.SEND,
    ORDER_STATUS.WAITING_CONFIRMATION,
    // the message printed on the order is only replaced when a new one is given
    { sentAt: new Date(), emails: recipients, ...(note ? { message: note } : {}) },
    site,
    userId
  );
  if (recipients.length === 0) return order;
  try {
    await emailOrder(orderId, recipients, note, site);
    await SaleOrder.updateOne({ _id: orderId, site }, { $set: { lastEmailedAt: new Date() } });
    return { ...order, emailSent: true, emailRecipients: recipients };
  } catch (error) {
    logger.warn('Email pesanan tidak terkirim', { id: orderId, error: error.message, code: error.code });
    return { ...order, emailSent: false, emailError: describeEmailError(error) };
  }
};

/**
 * Email an order that was already sent again, to the given addresses, else the ones saved on the order, else the
 * customer's. Unlike `sendSaleOrder` the email is the whole point, so a failure is an error.
 */
const resendSaleOrder = async (orderId, { emails, message } = {}, site) => {
  const doc = await getSaleOrderById(orderId, site);
  guardTransition(doc, ORDER_ACTION.RESEND);
  const recipients = resolveRecipients(emails, doc.emails, doc.customer && doc.customer.emails);
  if (recipients.length === 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Tidak ada alamat email penerima. Isi alamat email atau tambahkan email pada data kontak pelanggan.'
    );
  }
  const wait = resendWaitSeconds(doc.lastEmailedAt);
  if (wait > 0) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, `Email pesanan baru saja dikirim. Coba lagi dalam ${wait} detik.`);
  }
  assertEmailConfigured();
  // the pause is claimed in one step before sending, so two clicks at once cannot both send
  const now = new Date();
  const claimed = await SaleOrder.findOneAndUpdate(
    {
      _id: orderId,
      site,
      $or: [{ lastEmailedAt: null }, { lastEmailedAt: { $lte: new Date(now.getTime() - RESEND_MIN_SECONDS * 1000) } }],
    },
    { $set: { lastEmailedAt: now } }
  );
  if (!claimed) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, 'Email pesanan baru saja dikirim. Coba lagi sebentar lagi.');
  }
  try {
    await emailOrder(orderId, recipients, message, site);
  } catch (error) {
    // nothing went out: give the pause back so the user can retry at once
    await SaleOrder.updateOne({ _id: orderId, site }, { $set: { lastEmailedAt: doc.lastEmailedAt || null } });
    logger.warn('Email pesanan tidak terkirim', { id: orderId, error: error.message, code: error.code });
    throw new ApiError(emailFailureStatus(error), describeEmailError(error));
  }
  // the next dialog starts from the address used last
  await SaleOrder.updateOne({ _id: orderId, site }, { $set: { emails: recipients } });
  doc.emails = recipients;
  logger.info('Email pesanan dikirim ulang', { id: orderId, recipients: recipients.length });
  return {
    ...(await presentOne(doc, await settingService.getDecimalPrecision(site))),
    emailSent: true,
    emailRecipients: recipients,
  };
};

const confirmSaleOrder = (orderId, site, userId) =>
  transition(orderId, ORDER_ACTION.CONFIRM, ORDER_STATUS.CONFIRMED, { confirmedAt: new Date() }, site, userId);

/**
 * Apply `change` to the order (only if still in the status we checked) and free its quote, in one transaction, so the
 * quote can be turned into a new order again.
 */
const changeAndFreeQuote = (doc, change, site, userId) =>
  runInTransaction(async (session) => {
    const updated = await SaleOrder.findOneAndUpdate(
      { _id: doc._id, site, deleted: false, status: doc.status },
      { $set: { ...change, updatedBy: userId } },
      { new: true, session }
    );
    if (!updated) throw new ApiError(httpStatus.CONFLICT, CHANGED_MESSAGE);
    if (doc.quote) {
      await SaleQuote.updateOne({ _id: doc.quote, site, order: doc._id }, { $set: { order: null } }, { session });
    }
    return updated;
  });

const cancelSaleOrder = async (orderId, reason, site, userId) => {
  const doc = await getSaleOrderById(orderId, site);
  guardTransition(doc, ORDER_ACTION.CANCEL);
  const updated = await changeAndFreeQuote(
    doc,
    { status: ORDER_STATUS.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
    site,
    userId
  );
  logger.info('Pesanan dibatalkan', { id: updated.id, by: userId });
  return presentOne(updated, await settingService.getDecimalPrecision(site));
};

/** Delete a draft (soft delete). */
const deleteSaleOrder = async (orderId, site, userId) => {
  const doc = await getSaleOrderById(orderId, site);
  guardTransition(doc, ORDER_ACTION.DELETE);
  await changeAndFreeQuote(doc, { deleted: true, deletedAt: new Date() }, site, userId);
  logger.info('Pesanan dihapus', { id: orderId, by: userId });
};

/** A new draft with the same customer and items, dated today, with the same time to the target date. */
const duplicateSaleOrder = async (orderId, site, userId) => {
  const doc = await getSaleOrderById(orderId, site);
  const today = jakartaToday();
  let targetDate = null;
  if (doc.targetDate) {
    const days = moment
      .tz(doc.targetDate, APP_TIMEZONE)
      .startOf('day')
      .diff(moment.tz(doc.transactionDate, APP_TIMEZONE).startOf('day'), 'days');
    targetDate = addDays(today, Math.max(0, days));
  }
  return createSaleOrder({ ...copyOf(doc), transactionDate: today, targetDate }, site, userId);
};

/**
 * Claim a confirmed order for the invoice `saleId` that is about to be made: the order becomes COMPLETED and points
 * to the invoice. The update is conditional (`CONFIRMED`, no invoice yet), so two invoices cannot be made from one
 * order. The invoice must be for the order's customer. Called by the invoice service before it saves the invoice,
 * which calls `releaseFromInvoice` when saving fails.
 * @throws {ApiError} 404 (no such order), 400 (not confirmed, other customer), 409 (already invoiced)
 */
const claimForInvoice = async (orderId, saleId, customerId, site) => {
  const doc = await getSaleOrderById(orderId, site);
  if (doc.sale) throw new ApiError(httpStatus.CONFLICT, 'Pesanan ini sudah difakturkan');
  guardTransition(doc, ORDER_ACTION.INVOICE);
  if (String(idOf(doc.customer)) !== String(customerId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pelanggan faktur harus sama dengan pelanggan pesanan');
  }
  const claimed = await SaleOrder.findOneAndUpdate(
    { _id: orderId, site, deleted: false, status: ORDER_STATUS.CONFIRMED, sale: null },
    { $set: { status: ORDER_STATUS.COMPLETED, sale: saleId } }
  );
  if (!claimed) throw new ApiError(httpStatus.CONFLICT, 'Pesanan ini sudah difakturkan atau statusnya berubah');
  logger.info('Pesanan difakturkan', { id: orderId, sale: String(saleId) });
};

/**
 * Undo `claimForInvoice` when its invoice was not saved or has been voided: the order is CONFIRMED again and can be
 * invoiced again. Only the order that still points to this invoice is touched.
 */
const releaseFromInvoice = async (orderId, saleId, site, { session } = {}) => {
  await SaleOrder.updateOne(
    { _id: orderId, site, sale: saleId, status: ORDER_STATUS.COMPLETED },
    { $set: { status: ORDER_STATUS.CONFIRMED, sale: null } },
    { session }
  );
  logger.info('Pesanan dilepas dari faktur', { id: String(orderId), sale: String(saleId) });
};

module.exports = {
  claimForInvoice,
  releaseFromInvoice,
  getSaleOrderById,
  createSaleOrder,
  createSaleOrderFromQuote,
  getSaleOrders,
  getSaleOrderDetail,
  updateSaleOrder,
  printSaleOrder,
  sendSaleOrder,
  resendSaleOrder,
  confirmSaleOrder,
  cancelSaleOrder,
  deleteSaleOrder,
  duplicateSaleOrder,
};
