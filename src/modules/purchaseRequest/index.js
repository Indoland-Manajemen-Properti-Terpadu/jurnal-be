const controller = require('./purchaseRequest.controller');
const service = require('./purchaseRequest.service');
const validation = require('./purchaseRequest.validations');
const model = require('./purchaseRequest.model');
const routes = require('./purchaseRequest.routes');
const constant = require('./purchaseRequest.constant');

const PurchaseRequestModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchaseRequestModule;
