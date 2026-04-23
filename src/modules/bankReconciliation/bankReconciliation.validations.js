const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

module.exports.importBankStatements = {
  body: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
    entries: Joi.alternatives().try(
      Joi.array().items(
        Joi.object().keys({
          date: Joi.alternatives().try(Joi.date().iso(), Joi.string()).required(),
          description: Joi.string().allow('', null),
          amount: Joi.number().required(),
          reference: Joi.string().allow('', null),
        })
      ),
      Joi.string()
    ),
  }),
  file: Joi.any(),
};

module.exports.getReconciliationData = {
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

module.exports.createReconciliationAdjustment = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    adjustmentAccountId: Joi.string().required().custom(objectId),
    notes: Joi.string().allow('', null),
    description: Joi.string().allow('', null),
  }),
};
