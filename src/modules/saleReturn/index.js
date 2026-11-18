const controller = require('./saleReturn.controller');
const service = require('./saleReturn.service');
const validation = require('./saleReturn.validations');
const model = require('./saleReturn.model');
const routes = require('./saleReturn.routes');
const constant = require('./saleReturn.constant');

const SaleReturnModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = SaleReturnModule;
