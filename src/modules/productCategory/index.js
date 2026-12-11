const controller = require('./productCategory.controller');
const service = require('./productCategory.service');
const validation = require('./productCategory.validations');
const model = require('./productCategory.model');
const routes = require('./productCategory.routes');

const ProductCategoryModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = ProductCategoryModule;
