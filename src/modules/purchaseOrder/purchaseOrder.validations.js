const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { PO_STATUS } = require('./purchaseOrder.constant');

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ orderId: id.required() }) };

const getPurchaseOrders = {
  query: Joi.object().keys({
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(PO_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(PO_STATUS)))
    ),
    vendor: id,
    purchaseRequest: id,
    isService: Joi.boolean(),
    withReceipt: Joi.boolean(),
    search: Joi.string().trim().allow(''),
    ...periodQuery,
    sortBy: Joi.string(),
    sortOrder: Joi.string().valid('asc', 'desc'),
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
  }),
};

const updatePurchaseOrder = {
  ...idParam,
  body: Joi.object()
    .keys({
      transactionDate: Joi.date(),
      expectedDate: Joi.date().allow(null),
      warehouse: id.allow(null),
      deliveryAddress: Joi.string().trim().max(500).allow(''),
      memo: Joi.string().trim().max(2000).allow(''),
    })
    .min(1),
};

// addresses as a list or one comma separated text; `to` defaults to the vendor's emails
const emails = Joi.alternatives().try(
  Joi.array().items(Joi.string().trim().max(200)).max(10),
  Joi.string().trim().max(1000).allow('')
);

const sendPurchaseOrder = {
  ...idParam,
  body: Joi.object().keys({
    // false: only mark the order sent; true (default): also email its PDF to the vendor
    sendEmail: Joi.boolean().default(true),
    to: emails,
    cc: emails,
    note: Joi.string().trim().max(2000).allow(''),
  }),
};

const reorderItems = Joi.array()
  .items(
    Joi.object({
      sourceItemId: id.required(),
      quantity: Joi.number()
        .min(0)
        .custom((value, helpers) => (value > 0 && value < 0.01 ? helpers.error('number.min', { limit: 0.01 }) : value))
        .required(),
      unitPrice: Joi.number().min(0).required(),
    })
  )
  .min(1)
  .required();
const reorderNote = Joi.string().trim().max(2000).allow('');
const approvalStage = Joi.number().integer().min(0).required();
const priceChangeItems = Joi.array()
  .items(Joi.object({ purchaseOrderItem: id.required(), newUnitPrice: Joi.number().min(0).required() }))
  .min(0)
  .required();

module.exports = {
  listReorderSources: {
    query: Joi.object({
      search: Joi.string().trim().max(150).allow(''),
      page: Joi.number().integer().min(1),
      limit: Joi.number().integer().min(1).max(100),
    }),
  },
  previewReorder: { ...idParam, body: Joi.object({ items: reorderItems, note: reorderNote }).required() },
  submitReorder: {
    ...idParam,
    body: Joi.object({ items: reorderItems, note: reorderNote, idempotencyKey: Joi.string().guid().required() }).required(),
  },
  approveReorder: { ...idParam, body: Joi.object({ approvalStage, note: reorderNote }).required() },
  rejectReorder: {
    ...idParam,
    body: Joi.object({ approvalStage, reason: Joi.string().trim().max(2000).required() }).required(),
  },
  createPriceChange: {
    ...idParam,
    body: Joi.object({
      items: priceChangeItems.optional().default([]),
      freightAmount: Joi.number().min(0),
      shippingStops: Joi.number().integer().min(1).max(24),
      reason: Joi.string().trim().max(2000).required(),
      vendorInvoiceNumber: Joi.string().trim().max(100).allow(''),
      vendorInvoiceTotal: Joi.number().min(0),
    }).required(),
  },
  getPriceChanges: {
    query: Joi.object({
      status: Joi.string().valid('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      purchaseOrder: id,
      page: Joi.number().integer().min(1),
      limit: Joi.number().integer().min(1).max(100),
    }),
  },
  approvePriceChange: {
    params: Joi.object({ changeId: id.required() }),
    body: Joi.object({ approvalStage, note: reorderNote }),
  },
  rejectPriceChange: {
    params: Joi.object({ changeId: id.required() }),
    body: Joi.object({ approvalStage, reason: Joi.string().trim().max(2000).required() }),
  },
  getPurchaseOrders,
  getPurchaseOrder: idParam,
  updatePurchaseOrder,
  sendPurchaseOrder,
  closePurchaseOrder: { ...idParam, body: Joi.object().keys({ note: Joi.string().trim().max(1000).required() }) },
  voidPurchaseOrder: { ...idParam, body: Joi.object().keys({ reason: Joi.string().trim().max(500).required() }) },
  cancelOrderAdvance: {
    params: Joi.object().keys({ orderId: id.required(), requestId: id.required() }),
    body: Joi.object().keys({ reason: Joi.string().trim().max(500).required() }),
  },
  cancelAdvancePlan: {
    ...idParam,
    body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
  },
  approveAdvancePlan: { ...idParam, body: Joi.object().keys({ note: Joi.string().trim().max(1000).allow('') }) },
  rejectAdvancePlan: {
    ...idParam,
    body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
  },
  uploadAttachments: idParam,
  printPurchaseOrder: idParam,
};

/** Export accepts exactly the list filters; pagination is ignored by the export service. */
module.exports.exportList = {
  query: module.exports.getPurchaseOrders.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportDocument = {
  ...module.exports.getPurchaseOrder,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
