const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const productBody = Joi.object().keys({
  name: Joi.string().trim().required(),
  description: Joi.string().trim().allow('', null),
  productType: Joi.string().valid('Barang', 'Jasa').required(),
  unit: Joi.string().custom(objectId).allow('', null),
  buyPrice: Joi.number().min(0).default(0),
  sellPrice: Joi.number().min(0).default(0),
  tax: Joi.string().custom(objectId).allow('', null),
  accountInventory: Joi.string().custom(objectId).allow('', null),
  accountSales: Joi.string().custom(objectId).allow('', null),
  accountPurchase: Joi.string().custom(objectId).allow('', null),
  isActive: Joi.boolean().default(true),
});

module.exports.createProduct = {
  body: productBody,
};

module.exports.updateProduct = {
  params: Joi.object().keys({
    productId: Joi.string().custom(objectId).required(),
  }),
  body: productBody.fork(['name', 'productType'], (schema) => schema.optional()),
};

module.exports.getProducts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    productType: Joi.string().valid('Barang', 'Jasa').allow(''),
    isActive: Joi.string().valid('true', 'false').allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getProductDetail = {
  params: Joi.object().keys({
    productId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteProduct = {
  params: Joi.object().keys({
    productId: Joi.string().custom(objectId).required(),
  }),
};
