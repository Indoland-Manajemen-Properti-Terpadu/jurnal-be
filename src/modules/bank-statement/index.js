const routes = require('./bankStatement.routes');
const service = require('./bankStatement.service')

const BankStatementModule = {
  routes,
  service
};

module.exports = BankStatementModule;
