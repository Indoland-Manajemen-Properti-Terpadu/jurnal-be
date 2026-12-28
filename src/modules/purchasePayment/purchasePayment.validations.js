const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { PAYMENT_STATUS } = require('./purchasePayment.constant');

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ paymentId: id.required() }) };

const paymentFields = {
  transactionDate: Joi.date(),
  paymentMethod: id.allow('', null),
  depositAccount: id.allow('', null),
  referenceNumber: Joi.string().trim().max(100).allow('', null),
  tags: Joi.array().items(id),
  memo: Joi.string().trim().max(2000).allow('', null),
};

module.exports.createPurchasePayment = {
  body: Joi.object().keys({
    ...paymentFields,
    transactionDate: Joi.date().required(),
    // approved payment requests; a request of several vendors needs `vendor` (the voucher pays that vendor's bills only)
    paymentRequests: Joi.array().items(id.required()).min(1).required(),
    vendor: id,
  }),
};

/** One voucher per vendor of the payment requests, issued together. */
module.exports.createPurchasePaymentsByVendor = {
  body: Joi.object().keys({
    ...paymentFields,
    transactionDate: Joi.date().required(),
    paymentRequests: Joi.array().items(id.required()).min(1).required(),
  }),
};

module.exports.updatePurchasePayment = { ...idParam, body: Joi.object().keys(paymentFields).min(1) };

module.exports.getPurchasePayments = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(PAYMENT_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(PAYMENT_STATUS)))
    ),
    vendor: id,
    bill: id,
    paymentRequest: id,
    ...periodQuery,
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'totalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchasePayment = idParam;
module.exports.approvePurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(500).allow('') }),
};
module.exports.rejectPurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};
module.exports.uploadAttachments = idParam;

module.exports.payPurchasePayment = {
  ...idParam,
  body: Joi.object().keys({
    paidAt: Joi.date(),
    // Fee paid to the bank, separate from the amount paid to the vendor.
    adminFee: Joi.number().min(0).precision(2),
    referenceNumber: Joi.string().trim().max(100).allow(''),
    depositAccount: id,
    paymentMethod: id,
  }),
};

module.exports.voidPurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};

module.exports.exportDocument = {
  ...module.exports.getPurchasePayment,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportList = {
  query: module.exports.getPurchasePayments.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
