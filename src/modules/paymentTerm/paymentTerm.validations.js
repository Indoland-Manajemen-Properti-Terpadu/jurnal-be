const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createPaymentTerm = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    days: Joi.number().integer().min(0).required(),
  }),
};

module.exports.updatePaymentTerm = {
  params: Joi.object().keys({
    paymentTermId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string().trim(),
    days: Joi.number().integer().min(0),
  }),
};

module.exports.getPaymentTerms = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('asc'),
  }),
};

module.exports.getPaymentTermDetail = {
  params: Joi.object().keys({
    paymentTermId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deletePaymentTerm = {
  params: Joi.object().keys({
    paymentTermId: Joi.string().custom(objectId).required(),
  }),
};
