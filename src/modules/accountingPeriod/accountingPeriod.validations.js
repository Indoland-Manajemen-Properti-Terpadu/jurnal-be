const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

module.exports.createPeriod = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    type: Joi.string().valid('LOCK', 'CLOSE').required(),
    startDate: Joi.date().format('YYYY-MM-DD').raw().required(),
    endDate: Joi.date().format('YYYY-MM-DD').raw().required(),
    notes: Joi.string().allow('').optional(),
  }),
};

module.exports.updatePeriod = {
  params: Joi.object().keys({
    id: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object()
    .keys({
      name: Joi.string(),
      type: Joi.string().valid('LOCK', 'CLOSE'),
      startDate: Joi.date().format('YYYY-MM-DD').raw(),
      endDate: Joi.date().format('YYYY-MM-DD').raw(),
      isActive: Joi.boolean(),
      notes: Joi.string().allow('').optional(),
    })
    .min(1),
};

module.exports.reopenPeriod = {
  params: Joi.object().keys({
    id: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getPeriodById = {
  params: Joi.object().keys({
    id: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deletePeriod = {
  params: Joi.object().keys({
    id: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getPeriods = {
  query: Joi.object().keys({
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
    type: Joi.string().valid('LOCK', 'CLOSE'),
    isActive: Joi.boolean(),
    includeDeleted: Joi.boolean(),
  }),
};

module.exports.checkDateLock = {
  query: Joi.object().keys({
    date: Joi.date().format('YYYY-MM-DD').required(),
  }),
};
