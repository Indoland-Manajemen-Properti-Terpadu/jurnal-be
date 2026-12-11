const model = require('./categoryAccount.model');
const routes = require('./categoryAccount.route');
const controller = require('./categoryAccount.controller');
const service = require('./categoryAccount.service');

const CatgoryAccountModule = {
  model,
  routes,
  controller,
  service,
};

module.exports = CatgoryAccountModule;
