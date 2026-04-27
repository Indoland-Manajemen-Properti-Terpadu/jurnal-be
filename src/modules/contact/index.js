const controller = require('./contact.controller');
const service = require('./contact.service');
const validation = require('./contact.validations');
const model = require('./contact.model');
const routes = require('./contact.routes');

const ContactModule = {
  controller,
  service,
  validation,
  model,
  routes,
};

module.exports = ContactModule;
