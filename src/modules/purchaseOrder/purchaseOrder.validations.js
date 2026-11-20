const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { PO_STATUS } = require('./purchaseOrder.constant');

const idParam = { params: Joi.object().keys({ orderId: Joi.string().custom(objectId).required() }) };
const amountType = Joi.string().valid(...Object.values(AMOUNT_TYPE));

const money = {
  isPriceIncludeTax: Joi.boolean(),
  discountType: amountType.allow(null),
  discountValue: Joi.number().min(0),
  withholdingType: amountType.allow(null),
  withholdingValue: Joi.number().min(0),
  // account the PPh is credited to (default: the `purchase_withholding_payable` mapping) and its code, e.g. PPh23
  withholdingAccount: Joi.string().custom(objectId).allow('', null),
  withholdingTaxCode: Joi.string().trim().allow('', null),
};

const orderItem = Joi.object().keys({
  requestItem: Joi.string().custom(objectId).allow('', null),
  product: Joi.string().custom(objectId).allow('', null),
  description: Joi.string().trim().allow('', null),
  quantity: Joi.number().min(0.01).required(),
  unit: Joi.string().custom(objectId).allow('', null),
  unitPrice: Joi.number().min(0).required(),
  tax: Joi.string().custom(objectId).allow('', null),
});

/** A PO is always made from an approved PR; items default to the PR (or the chosen quotation). */
module.exports.createPurchaseOrder = {
  body: Joi.object().keys({
    purchaseRequest: Joi.string().custom(objectId).required(),
    transactionDate: Joi.date().required(),
    expectedDate: Joi.date().allow(null),
    // required for a PR without quotation; the vendor of the chosen quotation is used otherwise
    vendor: Joi.string().custom(objectId).allow('', null),
    warehouse: Joi.string().custom(objectId).allow('', null),
    paymentTerm: Joi.string().custom(objectId).allow('', null),
    deliveryAddress: Joi.string().trim().allow('', null),
    memo: Joi.string().trim().allow('', null),
    ...money,
    // price and tax per PR item; the other fields come from the PR
    items: Joi.array().items(
      Joi.object().keys({
        requestItem: Joi.string().custom(objectId).required(),
        unitPrice: Joi.number().min(0),
        tax: Joi.string().custom(objectId).allow('', null),
      })
    ),
  }),
};

module.exports.updatePurchaseOrder = {
  ...idParam,
  body: Joi.object()
    .keys({
      transactionDate: Joi.date(),
      expectedDate: Joi.date().allow(null),
      vendor: Joi.string().custom(objectId),
      warehouse: Joi.string().custom(objectId).allow('', null),
      paymentTerm: Joi.string().custom(objectId).allow('', null),
      deliveryAddress: Joi.string().trim().allow('', null),
      memo: Joi.string().trim().allow('', null),
      ...money,
      items: Joi.array().items(orderItem).min(1),
    })
    .min(1),
};

module.exports.getPurchaseOrders = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(PO_STATUS)),
    vendor: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchaseOrder = idParam;
module.exports.submitPurchaseOrder = idParam;
module.exports.closePurchaseOrder = idParam;
module.exports.uploadAttachments = idParam;

module.exports.approvePurchaseOrder = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().allow('', null) }),
};

module.exports.rejectPurchaseOrder = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.voidPurchaseOrder = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};
