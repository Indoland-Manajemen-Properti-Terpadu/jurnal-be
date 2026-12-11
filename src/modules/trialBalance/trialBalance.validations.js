const Joi = require('joi');
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

module.exports.getTrialBalance = {
  query: Joi.object()
    .keys({
      ...reportFilterQuery,
      allAccounts: Joi.boolean().default(false),
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(100).default(20),
    })
    .custom(maxOneYear),
};

// the exports follow the screen: mode Rinci / Ringkas and hide zero balances
module.exports.exportTrialBalance = {
  query: Joi.object()
    .keys({
      ...reportFilterQuery,
      mode: Joi.string().valid('rinci', 'ringkas').default('rinci'),
      hideZero: Joi.boolean().default(true),
    })
    .custom(maxOneYear),
};
