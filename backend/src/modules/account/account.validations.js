const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.draftInitCashAccount = {
  body: Joi.object().keys({
    period: Joi.string().required(),
    accounts: Joi.array().items(
      Joi.object().keys({
        account: Joi.string().required().custom(objectId),
        debit: Joi.number().default(0),
        credit: Joi.number().default(0),
      })
    ),
  }),
};

module.exports.commitCashAccount = {
  params: Joi.object().keys({
    draftId: Joi.string().custom(objectId),
  }),
  body: Joi.object().keys({
    period: Joi.string(),
    accounts: Joi.array().items(
      Joi.object().keys({
        account: Joi.string().required().custom(objectId),
        debit: Joi.number().default(0),
        credit: Joi.number().default(0),
      })
    ),
  }),
};
