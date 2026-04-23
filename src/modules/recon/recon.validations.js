const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.getReconciliation = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
};

module.exports.matchReconciliation = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    journalDetailId: Joi.string().required().custom(objectId),
  }),
};

module.exports.createAdjustment = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    adjustmentAccountId: Joi.string().required().custom(objectId),
    description: Joi.string().allow('').default(''),
    notes: Joi.string().allow('').default(''),
  }),
};
