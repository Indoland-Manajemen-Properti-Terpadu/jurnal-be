const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { DISCOUNT_TYPE } = require('../sale/sale.constant');
const { QUOTE_STATUS } = require('./saleQuote.constant');

const idParam = { params: Joi.object().keys({ quoteId: Joi.string().custom(objectId).required() }) };
const discountType = Joi.string().valid(DISCOUNT_TYPE.PERCENTAGE, DISCOUNT_TYPE.NOMINAL);
const reason = { body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }) };

const quoteItem = Joi.object().keys({
  product: Joi.string().custom(objectId).allow('', null),
  description: Joi.string().trim().allow('', null),
  quantity: Joi.number().min(0.01).required(),
  unitPrice: Joi.number().min(0).required(),
  tax: Joi.string().custom(objectId).allow('', null),
  taxes: Joi.array().items(Joi.string().custom(objectId)).unique(),
});

const fields = {
  customer: Joi.string().custom(objectId),
  transactionDate: Joi.date(),
  validUntil: Joi.date(),
  paymentTerm: Joi.string().custom(objectId).allow('', null),
  tags: Joi.array().items(Joi.string().custom(objectId)),
  unitTower: Joi.string().trim().allow('', null),
  customerRefNumber: Joi.string().trim().allow('', null),
  isPriceIncludeTax: Joi.boolean(),
  discountType: discountType.allow(null),
  discountValue: Joi.number()
    .min(0)
    .when('discountType', { is: DISCOUNT_TYPE.PERCENTAGE, then: Joi.number().max(100) }),
  terms: Joi.string().trim().allow('', null),
  // "Pesan di Penawaran": printed on the quote and the start of the email note
  message: Joi.string().trim().allow('', null).max(2000),
  // internal: never printed
  memo: Joi.string().trim().allow('', null),
};

/** The quote may not expire before its own date; checked here when the body carries both dates. */
const validUntilNotBeforeDate = (value, helpers) => {
  if (value.transactionDate && value.validUntil && new Date(value.validUntil) < new Date(value.transactionDate)) {
    return helpers.message('Tanggal berlaku sampai tidak boleh sebelum tanggal penawaran');
  }
  return value;
};

module.exports.createSaleQuote = {
  body: Joi.object()
    .keys({
      ...fields,
      customer: fields.customer.required(),
      transactionDate: fields.transactionDate.required(),
      validUntil: fields.validUntil.required(),
      // empty: numbered automatically (Settings > Penomoran Dokumen)
      transactionNumber: Joi.string().trim().allow('', null),
      items: Joi.array().items(quoteItem).min(1).required(),
    })
    .custom(validUntilNotBeforeDate),
};

module.exports.updateSaleQuote = {
  ...idParam,
  body: Joi.object()
    .keys({ ...fields, items: Joi.array().items(quoteItem).min(1) })
    .min(1)
    .custom(validUntilNotBeforeDate),
};

module.exports.getSaleQuotes = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    // EXPIRED is a SENT quote past its validity (see saleQuote.logic.js)
    status: Joi.string().valid(...Object.values(QUOTE_STATUS), 'EXPIRED'),
    tab: Joi.string().valid('running', 'accepted', 'finished'),
    actionable: Joi.boolean(),
    customer: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'validUntil', 'total'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getSaleQuote = idParam;
// Recipients and a note for the customer. Without `emails` a quote is marked as sent without an email (send), or
// the saved / customer addresses are used (resend).
const sendBody = {
  body: Joi.object().keys({
    emails: Joi.array().items(Joi.string().trim().email()).max(10),
    message: Joi.string().trim().allow('').max(2000),
  }),
};

module.exports.sendSaleQuote = { ...idParam, ...sendBody };
module.exports.resendSaleQuote = { ...idParam, ...sendBody };
module.exports.reviseSaleQuote = idParam;
module.exports.duplicateSaleQuote = idParam;
module.exports.deleteSaleQuote = idParam;
module.exports.acceptSaleQuote = idParam;
module.exports.uploadAttachments = idParam;
module.exports.rejectSaleQuote = { ...idParam, ...reason };
module.exports.voidSaleQuote = { ...idParam, ...reason };
