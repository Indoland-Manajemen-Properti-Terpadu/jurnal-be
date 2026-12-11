const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { OPNAME_STATUS } = require('./stock.constant');
const { REASON } = require('./opname.rules');

const day = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .message('Format tanggal harus YYYY-MM-DD');
const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ opnameId: id.required() }) };

const scope = Joi.object().keys({
  type: Joi.string().valid('all', 'category', 'manual').default('all'),
  categoryIds: Joi.array().items(id).max(100),
  productIds: Joi.array().items(id).max(500),
});

module.exports.createOpname = {
  body: Joi.object().keys({
    warehouse: id.required(),
    date: day.required(),
    scope,
    counterUser: id.allow(null, ''),
    notes: Joi.string().trim().max(1000).allow('', null),
  }),
};

const lineItem = Joi.object().keys({
  product: id.required(),
  // 0 is a count (the product is not there); null clears it
  countedQty: Joi.number().min(0).allow(null),
  reason: Joi.string()
    .valid(...Object.values(REASON))
    .allow(null),
  note: Joi.string().trim().max(500).allow(''),
  unitCost: Joi.number().min(0),
  needsRecount: Joi.boolean(),
});

module.exports.updateOpname = {
  ...idParam,
  body: Joi.object()
    .keys({
      warehouse: id,
      date: day,
      scope,
      counterUser: id.allow(null, ''),
      notes: Joi.string().trim().max(1000).allow('', null),
      lines: Joi.array().items(lineItem).min(1).max(500),
      // a product found on the shelf that was not in the list
      found: Joi.object().keys({ product: id.required(), countedQty: Joi.number().min(0) }),
    })
    .min(1),
};

module.exports.getOpnames = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    q: Joi.string().trim().allow(''),
    warehouse: id,
    // one or several, e.g. `status=counting&status=pending_approval`
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(OPNAME_STATUS)),
      Joi.array()
        .items(Joi.string().valid(...Object.values(OPNAME_STATUS)))
        .min(1)
    ),
    startDate: day,
    endDate: day,
  }),
};

module.exports.getRunning = { query: Joi.object().keys({ warehouseId: id.required() }) };
module.exports.getOpname = idParam;
module.exports.opnameAction = idParam;
module.exports.deleteOpname = idParam;
module.exports.approveOpname = { ...idParam, body: Joi.object().keys({ note: Joi.string().trim().max(500).allow('') }) };
module.exports.rejectOpname = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};
// the reason is required once the opname was posted (the service checks it)
module.exports.cancelOpname = { ...idParam, body: Joi.object().keys({ reason: Joi.string().trim().max(500).allow('') }) };

module.exports.setReasonAccounts = {
  body: Joi.object().keys({
    accounts: Joi.object()
      .pattern(Joi.string().valid(...Object.values(REASON)), id)
      .min(1)
      .required(),
  }),
};
