const Joi = require('joi').extend(require('@joi/date'));
const { COMPARE } = require('./balanceSheet.compare');
const { query: tagQuery } = require('../../utils/reportTags');

const query = Joi.object()
  .keys({
    ...tagQuery,
    date: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date().format('YYYY-MM-DD'),
    // Legacy PRO-129 query aliases; new clients should use endDate/date and compare=custom.
    as_of: Joi.date().format('YYYY-MM-DD'),
    compare_as_of: Joi.date().format('YYYY-MM-DD'),
    // start of the period, shown in headings and used to find the previous period (default: first day of the month)
    startDate: Joi.date().format('YYYY-MM-DD'),
    // list the accounts whose balance is 0
    showZero: Joi.boolean().default(false),
    // only the account categories
    summary: Joi.boolean().default(false),
    compare: Joi.string().valid(...Object.values(COMPARE)),
    // the other period when compare=custom
    compareStartDate: Joi.date().format('YYYY-MM-DD').when('compare', { is: COMPARE.CUSTOM, then: Joi.required() }),
    compareEndDate: Joi.date()
      .format('YYYY-MM-DD')
      .when('compare', { is: COMPARE.CUSTOM, then: Joi.date().min(Joi.ref('compareStartDate')).required() }),
  })
  .or('date', 'endDate', 'as_of')
  .oxor('compare', 'compare_as_of');

module.exports.getBalanceSheet = { query };

// the exports take the same filters and always contain every row
module.exports.exportBalanceSheet = { query };
