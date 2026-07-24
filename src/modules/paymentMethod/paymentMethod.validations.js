const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createPaymentMethod = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    external_id: Joi.string().trim().allow(null, ''),
    adminFee: Joi.number().min(0),
    defaultAccount: Joi.string().custom(objectId).allow(null, ''),
    feeAccount: Joi.string().custom(objectId).allow(null, ''),
  }),
};

module.exports.updatePaymentMethod = {
  params: Joi.object().keys({
    paymentMethodId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string().trim(),
    external_id: Joi.string().trim().allow(null, ''),
    adminFee: Joi.number().min(0),
    defaultAccount: Joi.string().custom(objectId).allow(null, ''),
    feeAccount: Joi.string().custom(objectId).allow(null, ''),
  }),
};

module.exports.getPaymentMethods = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    search: Joi.string().trim().allow(''),
    external_id: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('asc'),
  }),
};

module.exports.getPaymentMethodDetail = {
  params: Joi.object().keys({
    paymentMethodId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deletePaymentMethod = {
  params: Joi.object().keys({
    paymentMethodId: Joi.string().custom(objectId).required(),
  }),
};
