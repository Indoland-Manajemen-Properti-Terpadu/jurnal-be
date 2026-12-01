const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const line = Joi.object({
  account: Joi.string().custom(objectId).required(),
  month: Joi.number().integer().min(1).max(12).required(),
  amount: Joi.number().min(0).required(),
});
const body = Joi.object({
  name: Joi.string().trim().min(1).max(120).required(),
  lines: Joi.array().items(line).min(1).max(1200).required(),
});
const year = Joi.number().integer().min(2000).max(2100).required();

module.exports.list = { query: Joi.object({ year: year.optional() }) };
module.exports.get = { params: Joi.object({ year }) };
module.exports.evidence = {
  params: Joi.object({ year }),
  query: Joi.object({
    account: Joi.string().custom(objectId).required(),
    month: Joi.number().integer().min(1).max(12).required(),
  }),
};
module.exports.create = { body: body.keys({ year }) };
module.exports.update = {
  params: Joi.object({ year }),
  body: body.keys({
    revision: Joi.number().integer().min(1).required(),
    note: Joi.string().trim().max(500).allow('').default(''),
  }),
};
