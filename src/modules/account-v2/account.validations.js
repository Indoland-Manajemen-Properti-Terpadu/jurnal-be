const Joi = require('joi');
const { objectId, modelValidate } = require('../../validations/custom.validation');
const { Account } = require('../account/account.model');

module.exports.createAccount = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    accountNumber: Joi.string().required(),
    category: Joi.string().required(),
    headAccount: Joi.alternatives().conditional('subAccount', {
      is: Joi.exist(),
      otherwise: Joi.string().custom(objectId).optional().external(modelValidate(Account, '_id')),
    }),
    subAccount: Joi.alternatives().conditional('headAccount', {
      is: Joi.exist(),
      otherwise: Joi.string().custom(objectId).optional().external(modelValidate(Account, '_id')),
    }),
    isAllUser: Joi.bool(),
    allowedUsers: Joi.array().items(Joi.string().hex().length(24)).optional(),
    isAllRole: Joi.bool(),
    allowedRoles: Joi.array().items(Joi.string().hex().length(24)).optional(),
    // derived from the category (Kas & Bank); client input is ignored
    isBankAndCash: Joi.any().strip(),
  }),
};
