const controller = require('./tax.controller');
const service = require('./tax.service');
const validation = require('./tax.validations');
const model = require('./tax.model');
const routes = require('./tax.routes');

const TaxModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = TaxModule;
