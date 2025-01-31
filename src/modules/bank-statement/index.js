const routes = require('./bankStatement.routes');
const service = require('./bankStatement.service');
const model = require('./bankStatement.model');

const BankStatementModule = {
  routes,
  service,
  model,
};

module.exports = BankStatementModule;
