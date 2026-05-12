const controller = require('./sale.controller');
const service = require('./sale.service');
const validation = require('./sale.validations');
const model = require('./sale.model');
const routes = require('./sale.routes');
const constant = require('./sale.constant');

const SaleModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = SaleModule;
