const controller = require('./notification.controller');
const service = require('./notification.service');
const validation = require('./notification.validations');
const model = require('./notification.model');
const routes = require('./notification.routes');
const socket = require('./notification.socket');

const NotificationModule = {
  controller,
  service,
  validation,
  model,
  routes,
  socket,
};

module.exports = NotificationModule;
