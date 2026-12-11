const controller = require('./salePayment.controller');
const service = require('./salePayment.service');
const validation = require('./salePayment.validations');
const model = require('./salePayment.model');
const routes = require('./salePayment.routes');

const SalePaymentModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = SalePaymentModule;
