const controller = require('./tag.controller');
const service = require('./tag.service');
const validation = require('./tag.validations');
const model = require('./tag.model');
const routes = require('./tag.routes');

const TagModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = TagModule;
