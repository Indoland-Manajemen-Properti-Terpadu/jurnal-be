const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const productCategoryBody = Joi.object().keys({
  name: Joi.string().trim().required(),
  description: Joi.string().trim().allow('', null),
  isActive: Joi.boolean().default(true),
});

module.exports.createProductCategory = {
  body: productCategoryBody,
};

module.exports.updateProductCategory = {
  params: Joi.object().keys({
    productCategoryId: Joi.string().custom(objectId).required(),
  }),
  body: productCategoryBody.fork(['name'], (schema) => schema.optional()),
};

module.exports.getProductCategories = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    isActive: Joi.string().valid('true', 'false').allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getProductCategoryDetail = {
  params: Joi.object().keys({
    productCategoryId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteProductCategory = {
  params: Joi.object().keys({
    productCategoryId: Joi.string().custom(objectId).required(),
  }),
};
