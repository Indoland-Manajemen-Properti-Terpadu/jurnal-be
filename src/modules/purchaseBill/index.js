const controller = require('./purchaseBill.controller');
const service = require('./purchaseBill.service');
const validation = require('./purchaseBill.validations');
const model = require('./purchaseBill.model');
const routes = require('./purchaseBill.routes');
const constant = require('./purchaseBill.constant');

const PurchaseBillModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = PurchaseBillModule;
