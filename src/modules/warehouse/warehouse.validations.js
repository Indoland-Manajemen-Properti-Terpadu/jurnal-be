const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const idParam = Joi.object().keys({ warehouseId: Joi.string().custom(objectId).required() });

const fields = {
  name: Joi.string().trim().max(100),
  address: Joi.string().trim().max(300).allow('', null),
  city: Joi.string().trim().max(100).allow('', null),
  postalCode: Joi.string().trim().max(10).allow('', null),
  phone: Joi.string().trim().max(30).allow('', null),
  notes: Joi.string().trim().max(500).allow('', null),
  picUserId: Joi.string().custom(objectId).allow('', null),
};

module.exports.createWarehouse = {
  body: Joi.object().keys({
    // generated (GDG-###) when left out
    code: Joi.string().trim().max(20),
    ...fields,
    name: fields.name.required(),
    isDefault: Joi.boolean().default(false),
  }),
};

// the default and active state have their own calls (PATCH .../default and .../status); `isDefault` is accepted
// here so the edit form can send the whole warehouse, and ignored
module.exports.updateWarehouse = {
  params: idParam,
  body: Joi.object()
    .keys({ code: Joi.string().trim().max(20), ...fields, isDefault: Joi.boolean() })
    .min(1),
};

module.exports.getWarehouses = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    q: Joi.string().trim().allow(''),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('active', 'inactive', 'all'),
    isActive: Joi.boolean(),
  }),
};

module.exports.getWarehouse = { params: idParam };
module.exports.getWarehouseStock = { params: idParam };
module.exports.deleteWarehouse = { params: idParam };
module.exports.setDefaultWarehouse = { params: idParam };

module.exports.setWarehouseStatus = {
  params: idParam,
  body: Joi.object().keys({ status: Joi.string().valid('active', 'inactive').required() }),
};

module.exports.setMinStock = {
  params: idParam,
  body: Joi.object().keys({
    items: Joi.array()
      .items(
        Joi.object().keys({ productId: Joi.string().custom(objectId).required(), minQty: Joi.number().min(0).required() })
      )
      .min(1)
      .max(500)
      .required(),
  }),
};

module.exports.getAuditLog = {
  params: idParam,
  query: Joi.object().keys({ page: Joi.number().integer().min(1), limit: Joi.number().integer().min(1).max(100) }),
};
