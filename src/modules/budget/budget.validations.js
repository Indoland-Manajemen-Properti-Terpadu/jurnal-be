const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');
const { PERIOD, maxOneYear } = require('../../utils/reportFilter');
const { BUDGET_STATUS } = require('./budget.constant');

// omitted period = the months of the budget; dates are only used (and then required) for the custom period
const query = {
  budgetId: Joi.string().custom(objectId).required(),
  period: Joi.string().valid(...Object.values(PERIOD)),
  startDate: Joi.date().format('YYYY-MM-DD').when('period', { is: PERIOD.CUSTOM, then: Joi.required() }),
  endDate: Joi.date()
    .format('YYYY-MM-DD')
    .when('period', { is: PERIOD.CUSTOM, then: Joi.date().min(Joi.ref('startDate')).required() }),
};

// one language for every text of the report; without it the texts of the profit & loss sheet
const lang = Joi.string().valid('id', 'en');

module.exports.getBudgetSummary = {
  query: Joi.object().keys(query).custom(maxOneYear),
};

module.exports.getBudgetIncomeStatement = {
  query: Joi.object()
    .keys({
      ...query,
      lang,
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(500).default(20),
    })
    .custom(maxOneYear),
};

// the exports always contain every row
module.exports.exportBudgetIncomeStatement = {
  query: Joi.object()
    .keys({ ...query, lang })
    .custom(maxOneYear),
};

const month = Joi.string()
  .pattern(/^\d{4}-(0[1-9]|1[0-2])$/)
  .messages({ 'string.pattern.base': '{{#label}} harus berformat YYYY-MM' });

const budgetId = Joi.object().keys({ budgetId: Joi.string().custom(objectId).required() });

// one line per account; one amount per month of the budget (checked against the range in the service), on the
// normal side of the account; negative amounts are allowed (e.g. a correction)
const lines = Joi.array()
  .items(
    Joi.object().keys({
      account: Joi.string().custom(objectId).required(),
      amounts: Joi.array().items(Joi.number().min(-1e15).max(1e15)).min(1).max(12).required(),
    })
  )
  .unique((a, b) => a.account === b.account)
  .max(1000)
  .messages({ 'array.unique': 'Satu akun hanya boleh muncul sekali dalam anggaran' });

const fields = {
  name: Joi.string().trim().max(150),
  startMonth: month,
  endMonth: month,
  status: Joi.string().valid(...BUDGET_STATUS),
  notes: Joi.string().trim().max(1000).allow('', null),
  lines,
};

module.exports.getBudgets = {
  query: Joi.object().keys({
    year: Joi.number().integer().min(2000).max(2100),
    status: Joi.string().valid(...BUDGET_STATUS),
    search: Joi.string().trim().max(100).allow(''),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
  }),
};

module.exports.getBudget = { params: budgetId };

module.exports.createBudget = {
  body: Joi.object().keys({
    ...fields,
    name: fields.name.required(),
    startMonth: fields.startMonth.required(),
    endMonth: fields.endMonth.required(),
    status: fields.status.default('draft'),
    lines: lines.default([]),
  }),
};

module.exports.updateBudget = {
  params: budgetId,
  body: Joi.object().keys(fields).min(1),
};

module.exports.deleteBudget = { params: budgetId };

module.exports.getBudgetManagement = {
  query: Joi.object().keys({
    budgetId: Joi.string().custom(objectId).required(),
    lang,
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(500).default(20),
  }),
};

// the exports always contain every row
module.exports.exportBudgetManagement = {
  query: Joi.object().keys({ budgetId: Joi.string().custom(objectId).required(), lang }),
};
