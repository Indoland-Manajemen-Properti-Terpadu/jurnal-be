const Joi = require('joi');
const { PERIODS } = require('./purchase.period');

module.exports = {
  period: Joi.string().valid(...PERIODS),
  startDate: Joi.date(),
  endDate: Joi.date().when('startDate', { is: Joi.exist(), then: Joi.date().min(Joi.ref('startDate')) }),
};
