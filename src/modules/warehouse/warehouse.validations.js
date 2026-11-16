const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createWarehouse = {
  body: Joi.object().keys({
    code: Joi.string().trim().max(20).required(),
    name: Joi.string().trim().max(100).required(),
    address: Joi.string().trim().max(300).allow('', null),
    isDefault: Joi.boolean().default(false),
  }),
};

module.exports.updateWarehouse = {
  params: Joi.object().keys({ warehouseId: Joi.string().custom(objectId).required() }),
  body: Joi.object()
    .keys({
      code: Joi.string().trim().max(20),
      name: Joi.string().trim().max(100),
      address: Joi.string().trim().max(300).allow('', null),
      isDefault: Joi.boolean(),
      isActive: Joi.boolean(),
    })
    .min(1),
};

module.exports.getWarehouses = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    isActive: Joi.boolean(),
  }),
};

module.exports.getWarehouse = {
  params: Joi.object().keys({ warehouseId: Joi.string().custom(objectId).required() }),
};

module.exports.deleteWarehouse = {
  params: Joi.object().keys({ warehouseId: Joi.string().custom(objectId).required() }),
};
