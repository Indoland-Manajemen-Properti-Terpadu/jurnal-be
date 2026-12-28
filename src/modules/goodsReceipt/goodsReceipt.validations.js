const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { GR_STATUS, GR_DISPLAY_STATUS, GR_STATUS_FILTER_ALIASES, GR_KIND } = require('./goodsReceipt.constant');

const VALID_STATUS_FILTERS = [
  ...new Set([...Object.values(GR_STATUS), ...Object.values(GR_DISPLAY_STATUS), ...Object.keys(GR_STATUS_FILTER_ALIASES)]),
];

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ receiptId: id.required() }) };

const lines = Joi.array()
  .items(
    Joi.object().keys({
      purchaseOrderItem: id.required(),
      receivedQty: Joi.number().min(0).required(),
      rejectedQty: Joi.number().min(0),
    })
  )
  .min(1);

module.exports.createGoodsReceipt = {
  body: Joi.object().keys({
    purchaseOrder: id.required(),
    transactionDate: Joi.date().required(),
    deliveryNote: Joi.string().trim().max(100).allow('', null),
    warehouse: id.allow(null),
    memo: Joi.string().trim().max(2000).allow('', null),
    items: lines.required(),
  }),
};

module.exports.resubmitGoodsReceipt = {
  ...idParam,
  body: Joi.object().keys({
    transactionDate: Joi.date(),
    deliveryNote: Joi.string().trim().max(100).allow('', null),
    warehouse: id.allow(null),
    memo: Joi.string().trim().max(2000).allow('', null),
    items: lines,
  }),
};

module.exports.getGoodsReceipts = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...VALID_STATUS_FILTERS),
      Joi.array().items(Joi.string().valid(...VALID_STATUS_FILTERS))
    ),
    kind: Joi.string().valid(...Object.values(GR_KIND)),
    billable: Joi.boolean(),
    purchaseOrder: id,
    vendor: id,
    ...periodQuery,
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getGoodsReceipt = idParam;
module.exports.uploadAttachments = idParam;
module.exports.approveGoodsReceipt = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(1000).allow('') }),
};
module.exports.rejectGoodsReceipt = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().max(1000).required() }),
};
module.exports.voidGoodsReceipt = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};

/** Export accepts exactly the list filters; pagination is ignored by the export service. */
module.exports.exportList = {
  query: module.exports.getGoodsReceipts.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportDocument = {
  ...module.exports.getGoodsReceipt,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
