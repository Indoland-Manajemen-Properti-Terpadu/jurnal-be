const controller = require('./asset.controller');
const service = require('./asset.service');
const validation = require('./asset.validations');
const model = require('./asset.model');
const routes = require('./asset.routes');

const AssetModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = AssetModule;
