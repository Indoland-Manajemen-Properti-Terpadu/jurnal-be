const controller = require('./bankReconciliation.controller');
const service = require('./bankReconciliation.service');
const validation = require('./bankReconciliation.validations');
const model = require('./bankStatement.model');
const routes = require('./bankReconciliation.routes');

const BankReconciliationModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = BankReconciliationModule;
