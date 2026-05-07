const controller = require('./paymentTerm.controller');
const service = require('./paymentTerm.service');
const validation = require('./paymentTerm.validations');
const model = require('./paymentTerm.model');
const routes = require('./paymentTerm.routes');

const PaymentTermModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = PaymentTermModule;
