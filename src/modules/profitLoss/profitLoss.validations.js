const Joi = require('joi');
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

// one language for every text of the report; without it the texts of the PRO-GL sheet
const lang = Joi.string().valid('id', 'en');

module.exports.getProfitLoss = {
  query: Joi.object()
    .keys({
      ...reportFilterQuery,
      lang,
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(500).default(20),
    })
    .custom(maxOneYear),
};

// the exports always contain every row
module.exports.exportProfitLoss = {
  query: Joi.object()
    .keys({ ...reportFilterQuery, lang })
    .custom(maxOneYear),
};
