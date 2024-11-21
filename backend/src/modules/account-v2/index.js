const controller = require('./account.controller');
const service = require('./account.service');
const validation = require('./account.validations');
const routes = require('./account.routes');

const AccountModuleV2 = {
  controller,
  service,
  validation,
  routes,
};

module.exports = AccountModuleV2;
