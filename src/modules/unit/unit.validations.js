const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createUnit = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    symbol: Joi.string().trim().required(),
    description: Joi.string().trim().allow('', null),
  }),
};

module.exports.updateUnit = {
  params: Joi.object().keys({
    unitId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string().trim(),
    symbol: Joi.string().trim(),
    description: Joi.string().trim().allow('', null),
  }),
};

module.exports.getUnits = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getUnitDetail = {
  params: Joi.object().keys({
    unitId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteUnit = {
  params: Joi.object().keys({
    unitId: Joi.string().custom(objectId).required(),
  }),
};
