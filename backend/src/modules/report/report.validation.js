const Joi = require('joi').extend(require('@joi/date'));

module.exports.getIncomeStatement = {
  query: Joi.object().keys({
    fromDate: Joi.date().format('YYYY-MM-DD').required(),
    toDate: Joi.date().format('YYYY-MM-DD').required(),
  }),
};

module.exports.downloadIncomeStatement = {
  query: Joi.object().keys({
    fromDate: Joi.date().format('YYYY-MM-DD').required(),
    toDate: Joi.date().format('YYYY-MM-DD').required(),
    type: Joi.string().valid('csv', 'pdf').default('csv'),
  }),
};
