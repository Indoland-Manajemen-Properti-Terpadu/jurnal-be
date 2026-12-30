const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { SaleQuote } = require('./saleQuote.model');
const { QUOTE_STATUS, QUOTE_ACTION } = require('./saleQuote.constant');
const {
  getDisplayStatus,
  assertTransition,
  tabFilter,
  statusFilter,
  summarize,
  buildUpdateSet,
  jakartaToday,
  addDays,
  attachOrders,
} = require('./saleQuote.logic');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const settingService = require('../setting/setting.service');
const { assertEmailConfigured } = require('../sale/saleDocument.email');
const { describeEmailError } = require('../sale/sale.email');
const {
  resolveRecipients,
  buildQuoteEmail,
  resendWaitSeconds,
  emailFailureStatus,
  RESEND_MIN_SECONDS,
} = require('./saleQuote.email');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const companyProfileService = require('../companyProfile/companyProfile.service');
const { salesPdfModel, renderSalesPdf, salesPdfOptions } = require('../sale/sale.documentPdf');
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

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'validUntil', 'total'];
const DUPLICATE_KEY = 11000;
const APP_TIMEZONE = 'Asia/Jakarta';

const getSaleQuoteById = async (quoteId, site, { session } = {}) => {
  const doc = await SaleQuote.findOne({ _id: quoteId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Penawaran tidak ditemukan');
  return doc;
};

/** Quote as the API returns it: the document plus the status shown to users (EXPIRED is computed). */
const present = (doc, precision) => ({ ...doc.toJSON(), displayStatus: getDisplayStatus(doc), precision });

/**
 * Give the presented quotes `order: { id, transactionNumber }` instead of the bare id, so the page can show the order
 * number without another request. One query for all the quotes; the model is read lazily because the order module
 * requires this one.
 * @param {Array<Object>} quotes - presented quotes
 * @returns {Promise<Array<Object>>}
 */
const withOrderNumbers = async (quotes) => {
  const ids = [...new Set(quotes.filter((quote) => quote.order).map((quote) => String(quote.order)))];
  if (ids.length === 0) return quotes;
  const orders = await mongoose.models.SaleOrder.find({ _id: { $in: ids } }, { transactionNumber: 1 })
    .setOptions({ autopopulate: false })
    .lean();
  return attachOrders(quotes, orders);
};

/** One quote for the API, with its order as `{ id, transactionNumber }` like in the list, so a page can swap it in. */
const presentOne = async (doc, precision) => (await withOrderNumbers([present(doc, precision)]))[0];

/** Turn a logic error (`INVALID_STATUS`, `EXPIRED`) into a 400. */
const guardTransition = (doc, action) => {
  try {
    assertTransition(doc, action);
  } catch (error) {
    if (error.code === 'INVALID_STATUS' || error.code === 'EXPIRED') {
      throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    }
    throw error;
  }
};

const QUOTE_DATES_MESSAGE = 'Tanggal berlaku sampai tidak boleh sebelum tanggal penawaran';

/**
 * Create a quote as a draft. The number comes from Settings > Penomoran Dokumen unless the body gives one.
 */
const createSaleQuote = async (data, site, userId) => {
  assertNotBefore(data.transactionDate, data.validUntil, QUOTE_DATES_MESSAGE);
  await assertReferences(data, site);
  const precision = await settingService.getDecimalPrecision(site);
  const priced = await priceDocument({ ...data, items: cleanItems(data.items) }, site, precision);

  try {
    const doc = await runInTransaction(async (session) => {
      const transactionNumber = data.transactionNumber || (await generatePurchaseNumber(site, 'saleQuote', { session }));
      const { items: _items, ...header } = data;
      const [created] = await SaleQuote.create(
        [
          {
            ...header,
            ...priced,
            site,
            paymentTerm: data.paymentTerm || null,
            transactionNumber,
            status: QUOTE_STATUS.DRAFT,
            createdBy: userId,
            updatedBy: userId,
          },
        ],
        { session }
      );
      return created;
    });
    logger.info('Penawaran dibuat', { id: doc.id, transactionNumber: doc.transactionNumber });
    return presentOne(doc, precision);
  } catch (error) {
    if (error.code === DUPLICATE_KEY) throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor penawaran sudah dipakai');
    throw error;
  }
};

/**
 * List with filters and pagination. `summary` covers every quote that matches the filters except tab and status,
 * so the KPI cards do not change when the user switches tab.
 */
const getSaleQuotes = async (site, query = {}) => {
  const base = await baseListFilter(site, query);

  const narrowing = [];
  if (query.tab) narrowing.push(tabFilter(query.tab));
  if (query.status) narrowing.push(statusFilter(query.status));
  if (query.actionable) narrowing.push({ status: 'ACCEPTED', order: null });
  const filter = narrowing.length > 0 ? { $and: [base, ...narrowing] } : base;

  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const [page, allMatching, precision] = await Promise.all([
    SaleQuote.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true }),
    SaleQuote.find(base, 'status validUntil total finalAmount').lean(),
    settingService.getDecimalPrecision(site),
  ]);
  return {
    ...page,
    results: await withOrderNumbers(page.results.map((doc) => present(doc, precision))),
    summary: summarize(allMatching),
    precision,
  };
};

const getSaleQuoteDetail = async (quoteId, site) => {
  const [doc, precision] = await Promise.all([getSaleQuoteById(quoteId, site), settingService.getDecimalPrecision(site)]);
  return presentOne(doc, precision);
};

/** Update a draft; the totals are calculated again. Only a draft can change, also under concurrent requests. */
const updateSaleQuote = async (quoteId, data, site, userId) => {
  const doc = await getSaleQuoteById(quoteId, site);
  guardTransition(doc, QUOTE_ACTION.UPDATE);

  const transactionDate = data.transactionDate || doc.transactionDate;
  const validUntil = data.validUntil || doc.validUntil;
  assertNotBefore(transactionDate, validUntil, QUOTE_DATES_MESSAGE);
  await assertReferences(data, site, doc.paymentTerm);

  const { items, ...rest } = data;
  const source = items ? cleanItems(items) : storedItems(doc);
  const discount = resolveDiscountOrFail(data, doc);
  const precision = await settingService.getDecimalPrecision(site);
  const priced = await priceDocument(
    { items: source, isPriceIncludeTax: data.isPriceIncludeTax ?? doc.isPriceIncludeTax, ...discount },
    site,
    precision
  );

  const updated = await SaleQuote.findOneAndUpdate(
    { _id: quoteId, site, deleted: false, status: QUOTE_STATUS.DRAFT },
    { $set: buildUpdateSet({ ...rest, ...discount }, priced, userId) },
    { new: true }
  );
  if (!updated) throw new ApiError(httpStatus.CONFLICT, 'Status penawaran sudah berubah, muat ulang halaman');
  return presentOne(updated, precision);
};

/**
 * Move a quote to `to` only if it is still in the status we checked. Two requests racing (send and void, accept
 * and reject) cannot both win: the loser gets 409.
 */
const transition = async (quoteId, action, to, fields, site, userId, extraFilter = {}) => {
  const doc = await getSaleQuoteById(quoteId, site);
  guardTransition(doc, action);
  const updated = await SaleQuote.findOneAndUpdate(
    { _id: quoteId, site, deleted: false, status: doc.status, ...extraFilter },
    { $set: { ...fields, status: to, updatedBy: userId } },
    { new: true }
  );
  if (!updated) throw new ApiError(httpStatus.CONFLICT, 'Status penawaran sudah berubah, muat ulang halaman');
  logger.info('Status penawaran berubah', { id: updated.id, action, by: userId });
  return presentOne(updated, await settingService.getDecimalPrecision(site));
};

/** @returns {Promise<{buffer: Buffer, filename: string}>} */
const printSaleQuote = async (quoteId, site) => {
  const [doc, precision, company] = await Promise.all([
    getSaleQuoteById(quoteId, site),
    settingService.getDecimalPrecision(site),
    companyProfileService.getCompanyForDocuments(site),
  ]);
  const html = renderSalesPdf(salesPdfModel('quote', doc, precision, { status: getDisplayStatus(doc) }), company);
  // numbers can hold `/` (PNW/2026/11/0001), which does not belong in a file name
  const filename = `penawaran-${doc.transactionNumber.replace(/[^\w.-]+/g, '-')}.pdf`;
  return { buffer: await htmlToPdf(html, salesPdfOptions(doc.transactionNumber)), filename };
};

/** Email the quote PDF to `recipients`. Throws on any failure; the callers decide whether that is fatal. */
const emailQuote = async (quoteId, recipients, message, site) => {
  const [doc, precision, pdf] = await Promise.all([
    getSaleQuoteById(quoteId, site),
    settingService.getDecimalPrecision(site),
    printSaleQuote(quoteId, site),
  ]);
  const customerName = (doc.customer && (doc.customer.displayName || doc.customer.companyName)) || '';
  const { subject, text } = buildQuoteEmail({ quote: doc, customerName, precision, message });
  // loaded on first use: it opens an SMTP connection check when imported
  // eslint-disable-next-line global-require
  const emailService = require('../../services/email.service');
  await emailService.sendEmail(recipients, subject, text, {
    attachments: [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }],
  });
};

/**
 * Mark a draft as sent and, when recipients are given, email the quote PDF to them. The email is best effort: the
 * quote is already sent, so a mail problem is reported in `emailSent` / `emailError`, not raised. A missing or
 * unavailable mail server does not prevent the status change.
 */
const sendSaleQuote = async (quoteId, { emails, message } = {}, site, userId) => {
  const recipients = resolveRecipients(emails);
  const quote = await transition(
    quoteId,
    QUOTE_ACTION.SEND,
    QUOTE_STATUS.SENT,
    { sentAt: new Date(), emails: recipients, message: (message || '').trim() },
    site,
    userId
  );
  if (recipients.length === 0) return quote;
  try {
    assertEmailConfigured();
    await emailQuote(quoteId, recipients, message, site);
    await SaleQuote.updateOne({ _id: quoteId, site }, { $set: { lastEmailedAt: new Date() } });
    return { ...quote, emailSent: true, emailRecipients: recipients };
  } catch (error) {
    logger.warn('Email penawaran tidak terkirim', { id: quoteId, error: error.message, code: error.code });
    return { ...quote, emailSent: false, emailError: describeEmailError(error) };
  }
};

/**
 * Email a quote that was already sent (or accepted) again, to the given addresses, else the ones saved on the quote,
 * else the customer's. Unlike `sendSaleQuote` the email is the whole point, so a failure is an error.
 */
const resendSaleQuote = async (quoteId, { emails, message } = {}, site) => {
  const doc = await getSaleQuoteById(quoteId, site);
  guardTransition(doc, QUOTE_ACTION.RESEND);
  const recipients = resolveRecipients(emails, doc.emails, doc.customer && doc.customer.emails);
  if (recipients.length === 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Tidak ada alamat email penerima. Isi alamat email atau tambahkan email pada data kontak pelanggan.'
    );
  }
  const wait = resendWaitSeconds(doc.lastEmailedAt);
  if (wait > 0) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, `Email penawaran baru saja dikirim. Coba lagi dalam ${wait} detik.`);
  }
  assertEmailConfigured();
  // the pause is claimed in one step before sending, so two clicks at once cannot both send
  const now = new Date();
  const claimed = await SaleQuote.findOneAndUpdate(
    {
      _id: quoteId,
      site,
      $or: [{ lastEmailedAt: null }, { lastEmailedAt: { $lte: new Date(now.getTime() - RESEND_MIN_SECONDS * 1000) } }],
    },
    { $set: { lastEmailedAt: now } }
  );
  if (!claimed) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, 'Email penawaran baru saja dikirim. Coba lagi sebentar lagi.');
  }
  try {
    await emailQuote(quoteId, recipients, message ?? doc.message, site);
  } catch (error) {
    // nothing went out: give the pause back so the user can retry at once
    await SaleQuote.updateOne({ _id: quoteId, site }, { $set: { lastEmailedAt: doc.lastEmailedAt || null } });
    logger.warn('Email penawaran tidak terkirim', { id: quoteId, error: error.message, code: error.code });
    throw new ApiError(emailFailureStatus(error), describeEmailError(error));
  }
  // the next dialog starts from the address used last
  await SaleQuote.updateOne({ _id: quoteId, site }, { $set: { emails: recipients } });
  doc.emails = recipients;
  logger.info('Email penawaran dikirim ulang', { id: quoteId, recipients: recipients.length });
  return {
    ...(await presentOne(doc, await settingService.getDecimalPrecision(site))),
    emailSent: true,
    emailRecipients: recipients,
  };
};

const acceptSaleQuote = (quoteId, site, userId) =>
  transition(quoteId, QUOTE_ACTION.ACCEPT, QUOTE_STATUS.ACCEPTED, { acceptedAt: new Date() }, site, userId);

const rejectSaleQuote = (quoteId, reason, site, userId) =>
  transition(
    quoteId,
    QUOTE_ACTION.REJECT,
    QUOTE_STATUS.REJECTED,
    { rejectedAt: new Date(), rejectReason: reason },
    site,
    userId
  );

/** A quote that already became an order cannot be voided: cancel the order first. */
const voidSaleQuote = async (quoteId, reason, site, userId) => {
  const doc = await getSaleQuoteById(quoteId, site);
  if (doc.order) throw new ApiError(httpStatus.BAD_REQUEST, 'Penawaran sudah dibuat pesanan, batalkan pesanannya dulu');
  // `order: null` in the filter closes the race with an order being made at the same time
  return transition(quoteId, QUOTE_ACTION.VOID, QUOTE_STATUS.VOID, { voidReason: reason }, site, userId, { order: null });
};

/** Back to a draft (also after it expired) so it can be changed and sent again. */
const reviseSaleQuote = (quoteId, site, userId) =>
  transition(quoteId, QUOTE_ACTION.REVISE, QUOTE_STATUS.DRAFT, { sentAt: null }, site, userId);

/** Delete a draft (soft delete). */
const deleteSaleQuote = async (quoteId, site, userId) => {
  const doc = await getSaleQuoteById(quoteId, site);
  guardTransition(doc, QUOTE_ACTION.DELETE);
  const deleted = await SaleQuote.findOneAndUpdate(
    { _id: quoteId, site, deleted: false, status: QUOTE_STATUS.DRAFT },
    { $set: { deleted: true, deletedAt: new Date(), updatedBy: userId } }
  );
  if (!deleted) throw new ApiError(httpStatus.CONFLICT, 'Status penawaran sudah berubah, muat ulang halaman');
  logger.info('Penawaran dihapus', { id: quoteId, by: userId });
};

/** A new draft with the same customer and items, dated today and valid as long as the original was. */
const duplicateSaleQuote = async (quoteId, site, userId) => {
  const doc = await getSaleQuoteById(quoteId, site);
  // a customer deleted since leaves nothing to copy the quote to
  if (!doc.customer) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Pelanggan penawaran ini sudah dihapus, jadi penawaran tidak bisa diduplikasi'
    );
  }
  const today = jakartaToday();
  const validDays = Math.max(
    0,
    moment
      .tz(doc.validUntil, APP_TIMEZONE)
      .startOf('day')
      .diff(moment.tz(doc.transactionDate, APP_TIMEZONE).startOf('day'), 'days')
  );
  return createSaleQuote(
    {
      customer: idOf(doc.customer),
      paymentTerm: idOf(doc.paymentTerm),
      // tags deleted since are left out
      tags: doc.tags.filter(Boolean).map(idOf),
      unitTower: doc.unitTower,
      customerRefNumber: doc.customerRefNumber,
      isPriceIncludeTax: doc.isPriceIncludeTax,
      discountType: doc.discountType,
      discountValue: doc.discountValue,
      terms: doc.terms,
      message: doc.message,
      memo: doc.memo,
      items: storedItems(doc),
      transactionDate: today,
      validUntil: addDays(today, validDays),
    },
    site,
    userId
  );
};

const addSaleQuoteAttachments = async (quoteId, files, site) => {
  const doc = await getSaleQuoteById(quoteId, site);
  const saved = await common.addAttachments(doc, files, site);
  return presentOne(saved, await settingService.getDecimalPrecision(site));
};

module.exports = {
  getSaleQuoteById,
  createSaleQuote,
  getSaleQuotes,
  getSaleQuoteDetail,
  updateSaleQuote,
  sendSaleQuote,
  resendSaleQuote,
  acceptSaleQuote,
  rejectSaleQuote,
  voidSaleQuote,
  reviseSaleQuote,
  deleteSaleQuote,
  duplicateSaleQuote,
  addSaleQuoteAttachments,
  printSaleQuote,
};
