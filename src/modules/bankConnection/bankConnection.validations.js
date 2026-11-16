const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

const params = { params: Joi.object().keys({ connectionId: Joi.string().required().custom(objectId) }) };

module.exports.connect = {
  body: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
    bank: Joi.string().trim().max(50).required(),
    module: Joi.string().trim().max(50),
    accountNo: Joi.string().trim().max(50).required(),
    username: Joi.string().max(200).required(),
    password: Joi.string().max(200).required(),
  }),
};

module.exports.connectionParams = params;

module.exports.submitOtp = {
  ...params,
  body: Joi.object().keys({ token1: Joi.string().trim().max(50).required(), token2: Joi.string().trim().max(50) }),
};

module.exports.sync = {
  ...params,
  body: Joi.object().keys({ dateFrom: Joi.date().format('YYYY-MM-DD'), dateTo: Joi.date().format('YYYY-MM-DD') }),
};
