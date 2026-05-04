const controller = require('./product.controller');
const service = require('./product.service');
const validation = require('./product.validations');
const model = require('./product.model');
const routes = require('./product.routes');

const ProductModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = ProductModule;
