const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createTax = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    rate: Joi.number().min(0).max(100).required(),
    description: Joi.string().trim().allow('', null),
    salesAccount: Joi.string().custom(objectId).allow('', null),
    purchaseAccount: Joi.string().custom(objectId).allow('', null),
  }),
};

module.exports.updateTax = {
  params: Joi.object().keys({
    taxId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string().trim(),
    rate: Joi.number().min(0).max(100),
    description: Joi.string().trim().allow('', null),
    salesAccount: Joi.string().custom(objectId).allow('', null),
    purchaseAccount: Joi.string().custom(objectId).allow('', null),
  }),
};

module.exports.getTaxes = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getTaxDetail = {
  params: Joi.object().keys({
    taxId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteTax = {
  params: Joi.object().keys({
    taxId: Joi.string().custom(objectId).required(),
  }),
};
