const controller = require('./balanceSheet.controller');
const service = require('./balanceSheet.service');
const routes = require('./balanceSheet.routes');
const validations = require('./balanceSheet.validations');

const BalanceSheetModule = {
  controller,
  service,
  routes,
  validations,
};

module.exports = BalanceSheetModule;
