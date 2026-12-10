const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { APPROVAL_MODE, APPROVAL_STEPS } = require('./approval.catalog');

const level = Joi.object().keys({
  name: Joi.string().trim().max(60).allow('', null),
  mode: Joi.string()
    .valid(...Object.values(APPROVAL_MODE))
    .default(APPROVAL_MODE.ANY),
  roles: Joi.array().items(Joi.string().custom(objectId)).min(1).max(10).required(),
  // the level only applies from this amount (documents with an amount)
  minAmount: Joi.number().min(0).default(0),
});

module.exports.updateApprovalRule = {
  params: Joi.object().keys({
    key: Joi.string()
      .valid(...Object.keys(APPROVAL_STEPS))
      .required(),
  }),
  body: Joi.object()
    .keys({ levels: Joi.array().items(level).min(1).max(5), enabled: Joi.boolean() })
    .or('levels', 'enabled'),
};

module.exports.getApprovalRules = {
  query: Joi.object().keys({ feature: Joi.string().trim() }),
};
