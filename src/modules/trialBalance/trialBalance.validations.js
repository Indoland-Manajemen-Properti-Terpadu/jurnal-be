const Joi = require('joi');
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

module.exports.getTrialBalance = {
  query: Joi.object()
    .keys({
      ...reportFilterQuery,
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(100).default(20),
    })
    .custom(maxOneYear),
};

// the exports always contain every account
module.exports.exportTrialBalance = { query: Joi.object().keys(reportFilterQuery).custom(maxOneYear) };
