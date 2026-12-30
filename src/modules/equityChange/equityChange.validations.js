const moment = require('moment');
const Joi = require('joi').extend(require('@joi/date'));
const { query: tagQuery } = require('../../utils/reportTags');
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

const { period, startDate, endDate } = reportFilterQuery;

// one statement for all equity accounts: no account filter and no paging; the exports use the same query
module.exports.getEquityChange = {
  query: Joi.object()
    .keys({
      ...tagQuery,
      period,
      startDate,
      endDate,
      breakdown: Joi.string().valid('month', 'year'),
      lang: Joi.string().valid('id', 'en'),
      view: Joi.string().valid('summary', 'matrix', 'accounts'),
      compareStartDate: Joi.date().format('YYYY-MM-DD'),
      compareEndDate: Joi.date().format('YYYY-MM-DD').min(Joi.ref('compareStartDate')),
    })
    .and('compareStartDate', 'compareEndDate')
    .custom((value, helpers) => {
      if (!value.breakdown) return maxOneYear(value, helpers);
      if (value.compareStartDate) return helpers.message('Breakdown cannot include a comparison period');
      const count =
        moment(value.endDate)
          .startOf(value.breakdown)
          .diff(moment(value.startDate).startOf(value.breakdown), value.breakdown) + 1;
      return count > (value.breakdown === 'month' ? 12 : 5) ? helpers.message('Maximum 12 months or 5 years') : value;
    })
    .custom((value, helpers) => {
      if (value.compareStartDate) {
        const range = { startDate: value.compareStartDate, endDate: value.compareEndDate };
        const checked = maxOneYear(range, helpers);
        if (checked !== range) return checked;
      }
      return value;
    }),
};
