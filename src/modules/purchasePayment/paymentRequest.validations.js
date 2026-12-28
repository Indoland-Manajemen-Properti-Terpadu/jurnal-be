const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { VENDOR_OPTION_SOURCE } = require('./paymentRequest.vendorOptions');

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ requestId: id.required() }) };

const item = Joi.object().keys({
  bill: id.required(),
  // default: what is left of the bill
  amount: Joi.number().min(0.01),
});

module.exports.createPaymentRequest = {
  body: Joi.object().keys({
    kind: Joi.string()
      .valid(...Object.values(PAYMENT_REQUEST_KIND))
      .required(),
    transactionDate: Joi.date().required(),
    dueDate: Joi.date(),
    paymentSchedule: Joi.date(),
    depositAccount: id,
    fundingTransferJournals: Joi.array().items(id).unique(),
    // a down payment: the order and the amount (default: what is left of its down payment)
    purchaseOrder: Joi.when('kind', { is: PAYMENT_REQUEST_KIND.DP, then: id.required(), otherwise: Joi.forbidden() }),
    amount: Joi.when('kind', { is: PAYMENT_REQUEST_KIND.DP, then: Joi.number().min(0.01), otherwise: Joi.forbidden() }),
    advanceAccount: Joi.when('kind', { is: PAYMENT_REQUEST_KIND.DP, then: id.allow(null), otherwise: Joi.forbidden() }),
    // a settlement: bills of one or more vendors; `vendors` are the vendors chosen on the form (each needs a bill)
    vendors: Joi.when('kind', {
      is: PAYMENT_REQUEST_KIND.SETTLEMENT,
      then: Joi.array().items(id).min(1),
      otherwise: Joi.forbidden(),
    }),
    items: Joi.when('kind', {
      is: PAYMENT_REQUEST_KIND.SETTLEMENT,
      then: Joi.array().items(item).min(1).required(),
      otherwise: Joi.forbidden(),
    }),
    memo: Joi.string().trim().max(2000).allow('', null),
  }),
};

module.exports.updatePaymentRequest = {
  ...idParam,
  body: Joi.object()
    .keys({
      transactionDate: Joi.date(),
      dueDate: Joi.date(),
      paymentSchedule: Joi.date(),
      depositAccount: id,
      fundingTransferJournals: Joi.array().items(id).unique(),
      amount: Joi.number().min(0.01),
      advanceAccount: id.allow(null),
      vendors: Joi.array().items(id).min(1),
      items: Joi.array().items(item).min(1),
      memo: Joi.string().trim().max(2000).allow('', null),
    })
    .min(1),
};

module.exports.getPaymentRequests = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(PAYMENT_REQUEST_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(PAYMENT_REQUEST_STATUS)))
    ),
    ready: Joi.boolean(),
    kind: Joi.string().valid(...Object.values(PAYMENT_REQUEST_KIND)),
    vendor: id,
    purchaseOrder: id,
    bill: id,
    ...periodQuery,
    sortBy: Joi.string(),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPaymentRequest = idParam;
module.exports.getFundingOptions = { query: Joi.object().keys({ amount: Joi.number().min(0).default(0) }) };
module.exports.getVendorOptions = {
  query: Joi.object().keys({
    source: Joi.string()
      .valid(...Object.values(VENDOR_OPTION_SOURCE))
      .required(),
  }),
};
module.exports.submitPaymentRequest = idParam;
module.exports.uploadAttachments = idParam;
module.exports.approvePaymentRequest = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(1000).allow('') }),
};
module.exports.rejectPaymentRequest = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().max(1000).required() }),
};
module.exports.cancelPaymentRequest = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().max(500).required() }),
};

/** Export accepts exactly the list filters; pagination is ignored by the export service. */
module.exports.exportList = {
  query: module.exports.getPaymentRequests.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportDocument = {
  ...module.exports.getPaymentRequest,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
