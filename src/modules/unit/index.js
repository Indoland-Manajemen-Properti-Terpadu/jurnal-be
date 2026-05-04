const controller = require('./unit.controller');
const service = require('./unit.service');
const validation = require('./unit.validations');
const model = require('./unit.model');
const routes = require('./unit.routes');

const UnitModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = UnitModule;
