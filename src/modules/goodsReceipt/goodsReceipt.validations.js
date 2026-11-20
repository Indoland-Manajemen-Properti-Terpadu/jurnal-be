const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { GR_STATUS } = require('./goodsReceipt.constant');

const idParam = { params: Joi.object().keys({ receiptId: Joi.string().custom(objectId).required() }) };

module.exports.createGoodsReceipt = {
  body: Joi.object().keys({
    purchaseOrder: Joi.string().custom(objectId).required(),
    transactionDate: Joi.date().required(),
    // where stocked products go in; left out, the site's only (or default) warehouse is used
    warehouse: Joi.string().custom(objectId),
    deliveryNote: Joi.string().trim().allow('', null),
    memo: Joi.string().trim().allow('', null),
    items: Joi.array()
      .items(
        Joi.object().keys({
          purchaseOrderItem: Joi.string().custom(objectId).required(),
          receivedQty: Joi.number().min(0.01).required(),
        })
      )
      .min(1)
      .required(),
  }),
};

module.exports.getGoodsReceipts = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(GR_STATUS)),
    purchaseOrder: Joi.string().custom(objectId),
    vendor: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getGoodsReceipt = idParam;
module.exports.uploadAttachments = idParam;

module.exports.voidGoodsReceipt = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};
