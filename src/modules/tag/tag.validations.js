const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createTag = {
  body: Joi.object().keys({
    name: Joi.string()
      .trim()
      .min(1)
      .max(40)
      .pattern(/^[^,]+$/)
      .required(),
    color: Joi.string().trim().allow('', null),
  }),
};

module.exports.updateTag = {
  params: Joi.object().keys({
    tagId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string()
      .trim()
      .min(1)
      .max(40)
      .pattern(/^[^,]+$/),
    color: Joi.string().trim().allow('', null),
  }),
};

module.exports.getTags = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getTagDetail = {
  params: Joi.object().keys({
    tagId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteTag = {
  params: Joi.object().keys({
    tagId: Joi.string().custom(objectId).required(),
  }),
};
