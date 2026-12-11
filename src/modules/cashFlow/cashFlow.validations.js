const Joi = require('joi');
const { reportFilterQuery, maxOneYear } = require('../../utils/reportFilter');

const { period, startDate, endDate } = reportFilterQuery;

// one statement for all accounts: no account filter and no paging; the exports use the same query
module.exports.getCashFlow = { query: Joi.object().keys({ period, startDate, endDate }).custom(maxOneYear) };
