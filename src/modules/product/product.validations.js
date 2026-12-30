const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { MAX_UNIT_PRICE, UNIT_PRICE_MESSAGES, PRODUCT_TYPE_VALUES } = require('./product.rules');
const { parseProductTags } = require('./product.tags');

const tags = Joi.any().custom((value, helpers) => {
  try {
    return parseProductTags(value);
  } catch (error) {
    return helpers.message(error.message);
  }
});

const productType = Joi.string()
  .valid(...PRODUCT_TYPE_VALUES)
  .messages({ 'any.only': 'Jenis produk harus barang (goods) atau jasa (service)' });

const unitPrice = Joi.number().min(0).max(MAX_UNIT_PRICE).allow(null).messages(UNIT_PRICE_MESSAGES);

const productBody = Joi.object().keys({
  productCategory: Joi.string().custom(objectId).allow('', null),
  unit: Joi.string().custom(objectId).allow('', null),
  name: Joi.string().trim().required(),
  tags,
  description: Joi.string().trim().max(500).allow('', null),
  productType,
  sku: Joi.string().trim().max(100).allow('', null),
  image: Joi.string().allow('', null),
  external_code: Joi.string().trim().allow('', null),
  buyingInfo: Joi.object()
    .keys({
      isPurchased: Joi.boolean().default(false),
      unit: Joi.string().custom(objectId).allow('', null),
      unitPrice,
      purchaseAccount: Joi.string().custom(objectId).allow('', null),
      purchaseTax: Joi.string().custom(objectId).allow('', null),
      accountPayable: Joi.string().custom(objectId).allow('', null),
    })
    .unknown(false),
  sellingInfo: Joi.object()
    .keys({
      isSold: Joi.boolean().default(false),
      unit: Joi.string().custom(objectId).allow('', null),
      unitPrice,
      salesAccount: Joi.string().custom(objectId).allow('', null),
      salesTax: Joi.string().custom(objectId).allow('', null),
      accountReceivable: Joi.string().custom(objectId).allow('', null),
    })
    .unknown(false),
  inventoryInfo: Joi.object()
    .keys({
      isTracked: Joi.boolean().default(false),
      inventoryAccount: Joi.string().custom(objectId).allow('', null),
      minStock: Joi.number().min(0).default(0),
    })
    .unknown(false),
});

module.exports.createProduct = {
  body: productBody,
};

module.exports.updateProduct = {
  params: Joi.object().keys({
    productId: Joi.string().custom(objectId).required(),
  }),
  body: productBody.fork(['name'], (schema) => schema.optional()),
};

module.exports.getProducts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    hasExternalCode: Joi.boolean(),
    productType,
    tag: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId)).min(1)),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getProductStock = {
  params: Joi.object().keys({
    productId: Joi.string().custom(objectId).required(),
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

module.exports.getProductAccounts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    // sales -> revenue accounts, purchase -> cost / expense accounts, receivable -> receivables
    type: Joi.string().valid('sales', 'purchase', 'inventory', 'receivable').required(),
    search: Joi.string().trim().allow(''),
  }),
};
