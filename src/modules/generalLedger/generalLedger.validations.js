const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

const generalLedgerQuery = {
  startDate: Joi.date().format('YYYY-MM-DD').required(),
  endDate: Joi.date().format('YYYY-MM-DD').required(),
  accountIds: Joi.alternatives().try(
    Joi.array().items(Joi.string().custom(objectId)),
    Joi.string().custom(objectId)
  ).optional(),
};

module.exports.getGeneralLedger = {
  query: Joi.object().keys(generalLedgerQuery),
};

module.exports.exportGeneralLedger = {
  query: Joi.object().keys(generalLedgerQuery),
};
