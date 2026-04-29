const controller = require('./contact.controller');
const service = require('./contact.service');
const validation = require('./contact.validations');
const contactModel = require('./contact.model');
const contactGroupModel = require('./contactGroup.model');
const routes = require('./contact.routes');

const ContactModule = {
  controller,
  service,
  validation,
  model: {
    ...contactModel,
    ...contactGroupModel,
  },
  routes,
};

module.exports = ContactModule;
