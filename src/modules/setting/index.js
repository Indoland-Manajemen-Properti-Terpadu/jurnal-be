const controller = require('./setting.controller');
const service = require('./setting.service');
const validation = require('./setting.validations');
const model = require('./setting.model');
const routes = require('./setting.routes');

const SettingModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = SettingModule;
