const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');
const { PERIOD } = require('./profitLoss.calc');

const filter = {
  period: Joi.string()
    .valid(...Object.values(PERIOD))
    .default(PERIOD.CUSTOM),
  // dates are only used (and then required) for the custom period
  startDate: Joi.date().format('YYYY-MM-DD').when('period', { is: PERIOD.CUSTOM, then: Joi.required() }),
  endDate: Joi.date()
    .format('YYYY-MM-DD')
    .when('period', { is: PERIOD.CUSTOM, then: Joi.date().min(Joi.ref('startDate')).required() }),
  accountIds: Joi.alternatives()
    .try(Joi.array().items(Joi.string().custom(objectId)), Joi.string().custom(objectId))
    .optional(),
};

// same limit as the general ledger
const maxOneYear = (value, helpers) => {
  if (!value.startDate || !value.endDate) return value;
  const oneYearLater = new Date(value.startDate);
  oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);
  if (new Date(value.endDate) > oneYearLater) return helpers.message('Rentang waktu maksimal adalah 1 tahun');
  return value;
};

module.exports.getProfitLoss = {
  query: Joi.object()
    .keys({
      ...filter,
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(100).default(20),
    })
    .custom(maxOneYear),
};

// the exports always contain every row
module.exports.exportProfitLoss = { query: Joi.object().keys(filter).custom(maxOneYear) };
