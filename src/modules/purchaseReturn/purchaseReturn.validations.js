const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { RETURN_STATUS, RETURN_SETTLEMENT } = require('./purchaseReturn.constant');

const settlement = Joi.string().valid(...Object.values(RETURN_SETTLEMENT));

const idParam = { params: Joi.object().keys({ returnId: Joi.string().custom(objectId).required() }) };

const returnItem = Joi.object().keys({
  billItem: Joi.string().custom(objectId).required(),
  quantity: Joi.number().min(0.01).required(),
});

module.exports.createPurchaseReturn = {
  body: Joi.object().keys({
    bill: Joi.string().custom(objectId).required(),
    transactionDate: Joi.date().required(),
    reason: Joi.string().trim().min(3).required(),
    settlement,
    warehouse: Joi.string().custom(objectId).allow(null),
    items: Joi.array().items(returnItem).min(1).required(),
    memo: Joi.string().trim().allow('', null),
  }),
};

module.exports.previewPurchaseReturn = {
  body: Joi.object().keys({
    bill: Joi.string().custom(objectId).required(),
    items: Joi.array().items(returnItem).min(1).required(),
  }),
};

module.exports.updatePurchaseReturn = {
  ...idParam,
  body: Joi.object()
    .keys({
      transactionDate: Joi.date(),
      reason: Joi.string().trim().min(3),
      settlement,
      warehouse: Joi.string().custom(objectId).allow(null),
      items: Joi.array().items(returnItem).min(1),
      memo: Joi.string().trim().allow('', null),
    })
    .min(1),
};

module.exports.getPurchaseReturns = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(RETURN_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(RETURN_STATUS)))
    ),
    settlement,
    vendor: Joi.string().custom(objectId),
    bill: Joi.string().custom(objectId),
    ...periodQuery,
    // only returns that still hold credit with the vendor
    withCredit: Joi.boolean(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchaseReturn = idParam;
module.exports.postPurchaseReturn = idParam;
module.exports.uploadAttachments = idParam;

module.exports.voidPurchaseReturn = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.refundPurchaseReturn = {
  ...idParam,
  body: Joi.object().keys({
    transactionDate: Joi.date().required(),
    // cash or bank account the vendor paid into
    depositAccount: Joi.string().custom(objectId).required(),
    // default: all the credit left
    amount: Joi.number().min(0.01),
  }),
};

module.exports.exportReturnsList = {
  query: module.exports.getPurchaseReturns.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportReturnDetail = {
  ...idParam,
  query: Joi.object().keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
