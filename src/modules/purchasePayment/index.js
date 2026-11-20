const controller = require('./purchasePayment.controller');
const service = require('./purchasePayment.service');
const validation = require('./purchasePayment.validations');
const model = require('./purchasePayment.model');
const routes = require('./purchasePayment.routes');
const constant = require('./purchasePayment.constant');
const paymentRequestService = require('./paymentRequest.service');
const paymentRequestModel = require('./paymentRequest.model');
const paymentRequestRoutes = require('./paymentRequest.routes');
const paymentRequestConstant = require('./paymentRequest.constant');

const PurchasePaymentModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchasePaymentModule;

/** Payment requests live in this module: they are what a payment voucher pays. */
PurchasePaymentModule.paymentRequest = {
  service: paymentRequestService,
  model: paymentRequestModel,
  routes: paymentRequestRoutes,
  constant: paymentRequestConstant,
};
