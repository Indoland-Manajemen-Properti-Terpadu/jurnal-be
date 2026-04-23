const Joi = require('joi').extend(require('@joi/date'));

module.exports.getBalanceSheet = {
  query: Joi.object()
    .keys({
      date: Joi.date().format('YYYY-MM-DD'),
      endDate: Joi.date().format('YYYY-MM-DD'),
    })
    .or('date', 'endDate'),
};
