const controller = require('./paymentMethod.controller');
const service = require('./paymentMethod.service');
const validation = require('./paymentMethod.validations');
const model = require('./paymentMethod.model');
const routes = require('./paymentMethod.routes');

const PaymentMethodModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = PaymentMethodModule;
