const Joi = require('joi');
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
    startDate: Joi.date(),
    endDate: Joi.date(),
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

module.exports = {
  getPurchaseOrders,
  getPurchaseOrder: idParam,
  updatePurchaseOrder,
  sendPurchaseOrder,
  closePurchaseOrder: { ...idParam, body: Joi.object().keys({ note: Joi.string().trim().max(1000).required() }) },
  voidPurchaseOrder: { ...idParam, body: Joi.object().keys({ reason: Joi.string().trim().max(500).required() }) },
  uploadAttachments: idParam,
  printPurchaseOrder: idParam,
};
