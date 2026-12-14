const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const id = Joi.string().custom(objectId);
const advanceParam = { params: Joi.object().keys({ advanceId: id.required() }) };
const draft = Joi.object().keys({
  transactionDate: Joi.date().required(),
  dueDate: Joi.date().required(),
  beneficiary: id.required(),
  purpose: Joi.string().trim().min(3).max(1000).required(),
  requestedAmount: Joi.number().positive().precision(2).required(),
  attachments: Joi.array().items(id).max(10),
});

module.exports.create = { body: draft };
module.exports.update = { ...advanceParam, body: draft };
module.exports.list = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    status: Joi.string().valid(
      'DRAFT',
      'PENDING_VERIFICATION',
      'RETURNED',
      'APPROVED',
      'DISBURSED',
      'SETTLING',
      'CLOSED',
      'CANCELLED'
    ),
    search: Joi.string().trim().allow(''),
  }),
};
module.exports.get = advanceParam;
module.exports.action = advanceParam;
module.exports.reason = {
  ...advanceParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(1000).required() }),
};
module.exports.verify = {
  ...advanceParam,
  body: Joi.object().keys({
    approvedAmount: Joi.number().positive().precision(2),
    note: Joi.string().trim().max(1000).allow(''),
  }),
};
module.exports.paymentRequest = {
  ...advanceParam,
  body: Joi.object().keys({
    transactionDate: Joi.date(),
    paymentSchedule: Joi.date().required(),
    depositAccount: id.required(),
    memo: Joi.string().trim().max(2000).allow(''),
  }),
};
module.exports.refund = {
  ...advanceParam,
  body: Joi.object().keys({
    transactionDate: Joi.date().required(),
    account: id.required(),
    amount: Joi.number().positive().precision(2).required(),
    memo: Joi.string().trim().max(1000).allow(''),
  }),
};
module.exports.close = {
  ...advanceParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(1000).allow('') }),
};
