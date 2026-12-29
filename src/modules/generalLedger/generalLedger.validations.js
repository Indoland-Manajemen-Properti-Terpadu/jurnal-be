const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');
const { query: tagQuery } = require('../../utils/reportTags');

const indexedAccountIds = Joi.object()
  .pattern(/^\d+$/, Joi.string().custom(objectId))
  .min(1)
  .custom((value) =>
    Object.keys(value)
      .sort((left, right) => Number(left) - Number(right))
      .map((key) => value[key])
  );

const generalLedgerQuery = {
  ...tagQuery,
  startDate: Joi.date().format('YYYY-MM-DD').required(),
  endDate: Joi.date().format('YYYY-MM-DD').min(Joi.ref('startDate')).required(),
  accountIds: Joi.alternatives()
    .try(Joi.array().items(Joi.string().custom(objectId)), Joi.string().custom(objectId), indexedAccountIds)
    .optional(),
};

const maxOneYear = (value, helpers) => {
  const start = new Date(value.startDate);
  const end = new Date(value.endDate);
  const oneYearLater = new Date(start);
  oneYearLater.setFullYear(start.getFullYear() + 1);
  if (end > oneYearLater) {
    return helpers.message('Rentang waktu maksimal adalah 1 tahun');
  }
  return value;
};

module.exports.getGeneralLedger = {
  query: Joi.object()
    .keys({
      ...generalLedgerQuery,
      // pages of accounts; the exports always contain every account
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(100).default(20),
    })
    .custom(maxOneYear),
};

module.exports.exportGeneralLedger = {
  query: Joi.object().keys(generalLedgerQuery).custom(maxOneYear),
};
