const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { MOVEMENT_TYPE, TRANSFER_STATUS } = require('./stock.constant');

const day = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .message('Format tanggal harus YYYY-MM-DD');

module.exports.getBalances = {
  query: Joi.object().keys({ asOf: day, warehouse: Joi.string().custom(objectId), q: Joi.string().trim().allow('') }),
};

module.exports.getMovements = {
  query: Joi.object().keys({
    startDate: day,
    endDate: day,
    product: Joi.string().custom(objectId),
    warehouse: Joi.string().custom(objectId),
    type: Joi.string().valid(...Object.values(MOVEMENT_TYPE)),
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
  }),
};

module.exports.getStockCard = {
  query: Joi.object().keys({
    product: Joi.string().custom(objectId).required(),
    warehouse: Joi.string().custom(objectId),
    startDate: day,
    endDate: day,
  }),
};

module.exports.exportMovements = {
  query: Joi.object().keys({
    scope: Joi.string().valid('balances', 'movements').default('balances'),
    asOf: day,
    startDate: day,
    endDate: day,
    product: Joi.string().custom(objectId),
    warehouse: Joi.string().custom(objectId),
    type: Joi.string().valid(...Object.values(MOVEMENT_TYPE)),
  }),
};

module.exports.getAvailableStock = {
  query: Joi.object().keys({ warehouse: Joi.string().custom(objectId).required(), date: day }),
};

module.exports.createTransfer = {
  body: Joi.object().keys({
    transactionDate: Joi.date().iso().required(),
    fromWarehouse: Joi.string().custom(objectId).required(),
    toWarehouse: Joi.string().custom(objectId).required(),
    memo: Joi.string().trim().max(500).allow('', null),
    items: Joi.array()
      .items(
        Joi.object().keys({
          product: Joi.string().custom(objectId).required(),
          quantity: Joi.number().greater(0).required(),
        })
      )
      .min(1)
      .max(200)
      .required(),
  }),
};

module.exports.getTransfers = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    q: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(TRANSFER_STATUS)),
    warehouse: Joi.string().custom(objectId),
    startDate: day,
    endDate: day,
  }),
};

module.exports.getTransfer = { params: Joi.object().keys({ transferId: Joi.string().custom(objectId).required() }) };

module.exports.voidTransfer = {
  params: Joi.object().keys({ transferId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};

module.exports.approveTransfer = {
  params: Joi.object().keys({ transferId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({ note: Joi.string().trim().max(500).allow('', null) }),
};

module.exports.rejectTransfer = {
  params: Joi.object().keys({ transferId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};
