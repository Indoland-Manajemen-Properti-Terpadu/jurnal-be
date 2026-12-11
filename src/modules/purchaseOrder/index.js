const controller = require('./purchaseOrder.controller');
const service = require('./purchaseOrder.service');
const validation = require('./purchaseOrder.validations');
const model = require('./purchaseOrder.model');
const routes = require('./purchaseOrder.routes');
const constant = require('./purchaseOrder.constant');

const PurchaseOrderModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchaseOrderModule;
