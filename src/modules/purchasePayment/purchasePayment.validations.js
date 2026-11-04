const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { PAYMENT_STATUS, PAYMENT_TYPE } = require('./purchasePayment.constant');

const idParam = { params: Joi.object().keys({ paymentId: Joi.string().custom(objectId).required() }) };

const paymentItem = Joi.object().keys({
  bill: Joi.string().custom(objectId).required(),
  amount: Joi.number().min(0.01).required(),
});

const paymentFields = {
  transactionDate: Joi.date(),
  paymentMethod: Joi.string().custom(objectId).allow('', null),
  depositAccount: Joi.string().custom(objectId).allow('', null),
  referenceNumber: Joi.string().trim().allow('', null),
  tags: Joi.array().items(Joi.string().custom(objectId)),
  memo: Joi.string().trim().allow('', null),
};

module.exports.createPurchasePayment = {
  body: Joi.object().keys({
    ...paymentFields,
    transactionDate: Joi.date().required(),
    vendor: Joi.string().custom(objectId).required(),
    type: Joi.string()
      .valid(...Object.values(PAYMENT_TYPE))
      .default(PAYMENT_TYPE.BILL),
    // an advance has an amount and no bills; a payment has bills and no amount
    amount: Joi.when('type', {
      is: PAYMENT_TYPE.ADVANCE,
      then: Joi.number().min(0.01).required(),
      otherwise: Joi.forbidden(),
    }),
    purchaseOrder: Joi.when('type', {
      is: PAYMENT_TYPE.ADVANCE,
      then: Joi.string().custom(objectId).allow('', null),
      otherwise: Joi.forbidden(),
    }),
    items: Joi.when('type', {
      is: PAYMENT_TYPE.ADVANCE,
      then: Joi.forbidden(),
      otherwise: Joi.array().items(paymentItem).min(1).required(),
    }),
  }),
};

module.exports.updatePurchasePayment = {
  ...idParam,
  body: Joi.object()
    .keys({
      ...paymentFields,
      items: Joi.array().items(paymentItem).min(1),
      // advance only
      amount: Joi.number().min(0.01),
      purchaseOrder: Joi.string().custom(objectId).allow('', null),
    })
    .min(1),
};

module.exports.getPurchasePayments = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(PAYMENT_STATUS)),
    vendor: Joi.string().custom(objectId),
    bill: Joi.string().custom(objectId),
    type: Joi.string().valid(...Object.values(PAYMENT_TYPE)),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'totalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchasePayment = idParam;
module.exports.submitPurchasePayment = idParam;
module.exports.payPurchasePayment = idParam;
module.exports.uploadAttachments = idParam;

module.exports.approvePurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().allow('', null) }),
};

module.exports.rejectPurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.voidPurchasePayment = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};
