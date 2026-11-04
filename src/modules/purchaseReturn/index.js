const controller = require('./purchaseReturn.controller');
const service = require('./purchaseReturn.service');
const validation = require('./purchaseReturn.validations');
const model = require('./purchaseReturn.model');
const routes = require('./purchaseReturn.routes');
const constant = require('./purchaseReturn.constant');

const PurchaseReturnModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchaseReturnModule;
