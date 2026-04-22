const controller = require('./accountingPeriod.controller');
const service = require('./accountingPeriod.service');
const model = require('./accountingPeriod.model');
const routes = require('./accountingPeriod.routes');
const validations = require('./accountingPeriod.validations');

const AccountingPeriodModule = {
  controller,
  service,
  model,
  routes,
  validations,
};

module.exports = AccountingPeriodModule;
