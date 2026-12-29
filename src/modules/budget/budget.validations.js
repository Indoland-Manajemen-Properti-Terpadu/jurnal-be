const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { query: tagQuery } = require('../../utils/reportTags');
const importValidation = require('../productImport/productImport.validations');

const line = Joi.object({
  account: Joi.string().custom(objectId).required(),
  month: Joi.number().integer().min(1).max(12).required(),
  amount: Joi.number().min(0).required(),
});
const body = Joi.object({
  name: Joi.string().trim().min(1).max(120).required(),
  lines: Joi.array().items(line).max(60000).required(),
  note: Joi.string().trim().max(500).allow('').default(''),
});
const year = Joi.number().integer().min(2000).max(2100).required();

module.exports.list = { query: Joi.object({ year: year.optional() }) };
module.exports.get = { params: Joi.object({ year }), query: Joi.object(tagQuery) };
const importRevision = Joi.number().integer().min(0).required();
const importParams = Joi.object({ year });
module.exports.importTemplate = {
  params: importParams,
  body: Joi.object({ revision: importRevision, lines: Joi.array().items(line).max(60000).required() }),
};
module.exports.importPreview = {
  ...importValidation.preview,
  params: importParams,
  body: Joi.object({ revision: importRevision }),
};
module.exports.importApply = {
  ...importValidation.commit,
  params: importParams,
  body: Joi.object({ revision: importRevision, previewToken: Joi.string().max(4096).required() }),
};
module.exports.evidence = {
  params: Joi.object({ year }),
  query: Joi.object({
    ...tagQuery,
    account: Joi.string().custom(objectId).required(),
    month: Joi.number().integer().min(1).max(12).required(),
  }),
};
module.exports.create = { body: body.keys({ year }) };
module.exports.update = {
  params: Joi.object({ year }),
  body: body.keys({
    revision: Joi.number().integer().min(1).required(),
  }),
};
module.exports.approve = {
  params: Joi.object({ year }),
  body: Joi.object({ note: Joi.string().trim().max(500).allow('').default('') }),
};
module.exports.reject = {
  params: Joi.object({ year }),
  body: Joi.object({ reason: Joi.string().trim().min(1).max(500).required() }),
};
module.exports.export = {
  params: Joi.object({ year, format: Joi.string().valid('pdf', 'xlsx', 'csv').required() }),
  query: Joi.object({
    ...tagQuery,
    mode: Joi.string().valid('month', 'ytd', 'year').default('year'),
    month: Joi.number().integer().min(1).max(12).default(12),
  }),
};
