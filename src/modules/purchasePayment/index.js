const controller = require('./purchasePayment.controller');
const service = require('./purchasePayment.service');
const validation = require('./purchasePayment.validations');
const model = require('./purchasePayment.model');
const routes = require('./purchasePayment.routes');
const constant = require('./purchasePayment.constant');

const PurchasePaymentModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchasePaymentModule;
