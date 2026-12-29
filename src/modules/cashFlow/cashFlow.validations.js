const Joi = require('joi').extend(require('@joi/date'));
const { PERIOD } = require('../../utils/reportFilter');
const { validatePeriods } = require('./cashFlow.period');
const { objectId } = require('../../validations/custom.validation');
const { indirectDefinitions } = require('./cashFlow.statement');
const { ACCOUNT_ROLES, INDIRECT_TYPES, LINES, GROUPS } = require('./cashFlow.mapping');
const { query: tagQuery } = require('../../utils/reportTags');

const date = Joi.date().format('YYYY-MM-DD');
const month = Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/);
const year = Joi.number().integer().min(1000).max(9999);

// one statement for all accounts: no account filter and no paging; the exports use the same query
module.exports.getCashFlow = {
  query: Joi.object()
    .keys({
      ...tagQuery,
      period: Joi.string().valid(...Object.values(PERIOD), 'last_year'),
      startDate: date,
      endDate: date.min(Joi.ref('startDate')),
      compareStartDate: date,
      compareEndDate: date.min(Joi.ref('compareStartDate')),
      startMonth: month,
      endMonth: month,
      startYear: year,
      endYear: year,
      includeAccounts: Joi.boolean().default(true),
      includeReconciliation: Joi.boolean().default(true),
      includeNonCash: Joi.boolean().default(false),
      includeTransactions: Joi.boolean().default(false),
      method: Joi.string().valid('direct', 'indirect').default('direct'),
      comparison: Joi.string()
        .valid('none', 'previous_period', 'previous_year', 'custom', 'monthly', 'yearly')
        .default('none'),
      showZero: Joi.boolean().default(false),
      detail: Joi.string().valid('summary', 'detailed').default('summary'),
    })
    .and('startDate', 'endDate')
    .and('compareStartDate', 'compareEndDate')
    .and('startMonth', 'endMonth')
    .and('startYear', 'endYear')
    .custom(validatePeriods),
};

module.exports.getTransactions = {
  query: module.exports.getCashFlow.query.keys({
    lineKey: Joi.string()
      .valid(
        ...GROUPS.map((group) => group.key),
        ...LINES.map((line) => line.key),
        ...indirectDefinitions.map(([key]) => key),
        'profitBeforeTax',
        'exchangeEffect',
        'transitChange'
      )
      .required(),
    accountId: Joi.string().custom(objectId),
    comparison: Joi.string().valid('none', 'monthly', 'yearly').default('none'),
  }),
};

module.exports.updateMappings = {
  body: Joi.object().keys({
    entries: Joi.array()
      .items(
        Joi.object().keys({
          account: Joi.string().custom(objectId).required(),
          role: Joi.string()
            .valid(...ACCOUNT_ROLES)
            .empty(Joi.valid(null, '')),
          inflow: Joi.string()
            .valid(...LINES.filter((line) => line.direction === 'in').map((line) => line.key))
            .empty(Joi.valid(null, '')),
          outflow: Joi.string()
            .valid(...LINES.filter((line) => line.direction === 'out').map((line) => line.key))
            .empty(Joi.valid(null, '')),
          indirect: Joi.string()
            .valid(...INDIRECT_TYPES)
            .empty(Joi.valid(null, '')),
        })
      )
      .unique('account')
      .max(5000)
      .required(),
  }),
};
