const controller = require('./saleOrder.controller');
const service = require('./saleOrder.service');
const validation = require('./saleOrder.validations');
const model = require('./saleOrder.model');
const routes = require('./saleOrder.routes');
const constant = require('./saleOrder.constant');

const SaleOrderModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = SaleOrderModule;
