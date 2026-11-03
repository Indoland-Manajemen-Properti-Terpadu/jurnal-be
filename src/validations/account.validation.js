const Joi = require('joi');
const { objectId } = require('./custom.validation');

const createAccount = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    accountNumber: Joi.string().required(),
    category: Joi.string().required(),
    headAccountId: Joi.array().items(Joi.string().hex().length(24)).optional(),
    subAccountId: Joi.custom(objectId),
    isAllUser: Joi.bool(),
    allowedUsers: Joi.array().items(Joi.string().hex().length(24)).optional(),
    isAllRole: Joi.bool(),
    allowedRoles: Joi.array().items(Joi.string().hex().length(24)).optional(),
    // derived from the category (Kas & Bank); client input is ignored
    isBankAndCash: Joi.any().strip(),
    isContra: Joi.bool().default(false),
  }),
};

const deleteAccount = {
  body: Joi.object().keys({
    accountIds: Joi.array().items(Joi.custom(objectId)).min(1).required(),
  }),
};

const updateAccount = {
  params: Joi.object().keys({
    accountId: Joi.required().custom(objectId),
  }),
  body: Joi.object().keys({
    name: Joi.string().required(),
    accountNumber: Joi.string().required(),
    category: Joi.string().required(),
    headAccount: Joi.custom(objectId),
    subAccount: Joi.array().items(Joi.string().hex().length(24)).optional(),
    // derived from the category (Kas & Bank); client input is ignored
    isBankAndCash: Joi.any().strip(),
    isContra: Joi.bool().default(false),
  }),
};

module.exports = {
  createAccount,
  updateAccount,
  deleteAccount,
};
