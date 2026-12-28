const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { PR_STATUS, ITEM_KIND, PROCUREMENT_ROUTE, PROCUREMENT_STATUS } = require('./purchaseRequest.constant');

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ requestId: id.required() }) };
const text = (max = 1000) => Joi.string().trim().max(max).allow('', null);

const requestItem = Joi.object().keys({
  product: id.allow('', null),
  kind: Joi.string().valid(...Object.values(ITEM_KIND)),
  description: text(500),
  specification: text(1000),
  quantity: Joi.number().min(0.01).required(),
  unit: id.allow('', null),
});

const requestFields = {
  transactionDate: Joi.date().required(),
  requiredDate: Joi.date().allow(null),
  department: id.allow(null),
  purpose: text(1000),
  requester: id,
  iom: Joi.object().keys({ number: text(100), date: Joi.date().allow(null) }),
  items: Joi.array().items(requestItem).min(1).required(),
  memo: text(2000),
  // where the goods go (an active warehouse); empty means the main warehouse. Ignored when every item is a service
  deliveryWarehouseId: id.allow('', null),
};

const createPurchaseRequest = { body: Joi.object().keys(requestFields) };

const updatePurchaseRequest = {
  ...idParam,
  body: Joi.object()
    .keys({ ...requestFields, transactionDate: Joi.date(), items: Joi.array().items(requestItem).min(1) })
    .min(1),
};

const getPurchaseRequests = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(PR_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(PR_STATUS)))
    ),
    procurementStatus: Joi.string().valid(...Object.values(PROCUREMENT_STATUS)),
    route: Joi.string().valid(...Object.values(PROCUREMENT_ROUTE)),
    department: id,
    mine: Joi.boolean(),
    // approved procurements waiting for their order
    readyForOrder: Joi.boolean(),
    hasPO: Joi.boolean(),
    search: Joi.string().trim().allow(''),
    ...periodQuery,
    sortBy: Joi.string(),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

const noteBody = (required) => Joi.object().keys({ note: required ? Joi.string().trim().max(1000).required() : text() });

const quote = Joi.object().keys({
  // id of an existing quotation (keeps its attachments)
  id,
  vendor: id.required(),
  quotationNumber: text(100),
  validUntil: Joi.date().allow(null),
  description: text(2000),
  paymentTerm: id.allow(null),
  // values agreed for this quotation instead of the term defaults
  termOverrides: Joi.object().keys({
    advancePercent: Joi.number().min(0).max(100).allow(null),
    installments: Joi.number().integer().min(2).allow(null),
    installmentPercents: Joi.array().items(Joi.number().greater(0).precision(2)),
    periodUnit: Joi.string().valid('monthly', 'quarterly', 'semiannual', 'yearly').allow(null),
    dueDays: Joi.number().integer().min(0).allow(null),
    periods: Joi.number().integer().min(2).allow(null),
    retentionPercent: Joi.number().min(0).max(100).allow(null),
    maintenanceMonths: Joi.number().integer().min(0).allow(null),
    maintenanceDuration: Joi.number().integer().min(0).allow(null),
    maintenanceUnit: Joi.string().valid('day', 'month', 'year').allow(null),
  }),
  leadDays: Joi.number().integer().min(0),
  warranty: text(100),
  withReceipt: Joi.boolean(),
  isPriceIncludeTax: Joi.boolean(),
  // the discount as typed: rupiah (`nominal`) or percent of the subtotal (`percentage`); `discountAmount` is the
  // older rupiah-only field, still read when `discountType` is not sent
  discountType: Joi.string().valid('nominal', 'percentage'),
  discountValue: Joi.number()
    .min(0)
    .when('discountType', { is: 'percentage', then: Joi.number().max(100) }),
  discountAmount: Joi.number().min(0),
  shippingMode: Joi.string().valid('once', 'split', 'perTerm'),
  shippingStops: Joi.number().integer().min(1).max(24),
  shipping: Joi.number().min(0),
  shippingAmount: Joi.number().min(0),
  lines: Joi.array()
    .items(
      Joi.object().keys({
        requestItem: id.required(),
        unitPrice: Joi.number().min(0).required(),
        finalPrice: Joi.number().min(0).allow(null),
        specification: text(1000),
        tax: id.allow(null),
        taxes: Joi.array().items(id).unique().max(10),
      })
    )
    .required(),
  scores: Joi.object().keys({
    price: Joi.number().integer().min(1).max(5),
    spec: Joi.number().integer().min(1).max(5),
    delivery: Joi.number().integer().min(1).max(5),
    term: Joi.number().integer().min(1).max(5),
  }),
});

const updateProcurement = {
  ...idParam,
  body: Joi.object()
    .keys({
      route: Joi.string().valid(...Object.values(PROCUREMENT_ROUTE)),
      singleReason: text(1000),
      belowMinQuotesReason: text(1000),
      quotes: Joi.array().items(quote),
      winner: id.allow(null),
      reason: text(1000),
      negotiationNote: text(1000),
      revisionNote: text(1000),
    })
    .min(1),
};

module.exports = {
  createPurchaseRequest,
  updatePurchaseRequest,
  getPurchaseRequests,
  getPurchaseRequest: idParam,
  submitPurchaseRequest: idParam,
  verifyPurchaseRequest: { ...idParam, body: noteBody(false) },
  returnPurchaseRequest: { ...idParam, body: noteBody(true) },
  cancelPurchaseRequest: { ...idParam, body: Joi.object().keys({ reason: Joi.string().trim().max(500).required() }) },
  updateProcurement,
  submitProcurement: { ...idParam, body: Joi.object().keys({ revisionNote: Joi.string().trim().max(1000) }) },
  createOrders: idParam,
  approveProcurement: { ...idParam, body: noteBody(false) },
  rejectProcurement: {
    ...idParam,
    body: Joi.object().keys({
      rejectKind: Joi.string().valid('REVISION', 'VENDOR').required(),
      reason: Joi.string().trim().max(1000).required(),
    }),
  },
  uploadAttachments: {
    ...idParam,
    body: Joi.object().keys({ target: Joi.string().valid('request', 'iom', 'quote', 'negotiation'), quoteId: id }),
  },
};

/** Export accepts exactly the list filters; pagination is ignored by the export service. */
module.exports.exportList = {
  query: module.exports.getPurchaseRequests.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportDocument = {
  ...module.exports.getPurchaseRequest,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
