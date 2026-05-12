const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createSalePayment = {
  body: Joi.object().keys({
    sale: Joi.string().custom(objectId).required(),
    depositAccount: Joi.string().custom(objectId).required(),
    paymentMethod: Joi.string().custom(objectId).allow('', null),
    paymentDate: Joi.date().required(),
    dueDate: Joi.date().allow(null),
    tags: Joi.array().items(Joi.string().custom(objectId)).default([]),
    transactionNumber: Joi.string().trim().allow('', null),
    memo: Joi.string().trim().allow('', null),
    amount: Joi.number().min(0.01).required(),
  }),
};

module.exports.getPaymentsBySale = {
  params: Joi.object().keys({
    saleId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getSalePaymentDetail = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteSalePayment = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.printReceipt = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};
