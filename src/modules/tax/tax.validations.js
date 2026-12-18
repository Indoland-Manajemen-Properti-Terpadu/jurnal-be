const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createTax = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    taxType: Joi.string().valid('ppn', 'other').required(),
    rate: Joi.number().min(0).max(100).required(),
    dppNumerator: Joi.number().positive().default(1),
    dppDenominator: Joi.number().positive().default(1),
    purchaseImpact: Joi.string().valid('add', 'deduct').default('add'),
    isActive: Joi.boolean(),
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
    taxType: Joi.string().valid('ppn', 'other'),
    rate: Joi.number().min(0).max(100),
    dppNumerator: Joi.number().positive(),
    dppDenominator: Joi.number().positive(),
    purchaseImpact: Joi.string().valid('add', 'deduct'),
    isActive: Joi.boolean(),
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
