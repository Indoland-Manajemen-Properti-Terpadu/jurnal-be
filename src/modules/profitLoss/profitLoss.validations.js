const Joi = require('joi').extend(require('@joi/date'));
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

// one language for every text of the report; without it the texts of the PRO-GL sheet
const lang = Joi.string().valid('id', 'en');

// optional comparison range of the income statement; both dates together or neither
const compare = {
  compareStartDate: Joi.date().format('YYYY-MM-DD'),
  compareEndDate: Joi.date().format('YYYY-MM-DD').min(Joi.ref('compareStartDate')),
};
const compareRules = (schema) => schema.and('compareStartDate', 'compareEndDate');

module.exports.getProfitLoss = {
  query: compareRules(
    Joi.object()
      .keys({
        ...reportFilterQuery,
        ...compare,
        lang,
        page: Joi.number().integer().min(1).default(1),
        limit: Joi.number().integer().min(1).max(500).default(20),
      })
      .custom(maxOneYear)
  ),
};

// the exports always contain every row; `mode` and `hideZero` follow the screen (§5.6)
module.exports.exportProfitLoss = {
  query: compareRules(
    Joi.object()
      .keys({
        ...reportFilterQuery,
        ...compare,
        lang,
        fund: Joi.string().valid('total', 'restricted', 'unrestricted'),
        mode: Joi.string().valid('rinci', 'ringkas').default('rinci'),
        hideZero: Joi.boolean().default(true),
      })
      .custom(maxOneYear)
  ),
};
