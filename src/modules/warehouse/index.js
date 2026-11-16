const controller = require('./warehouse.controller');
const service = require('./warehouse.service');
const validation = require('./warehouse.validations');
const model = require('./warehouse.model');
const routes = require('./warehouse.routes');

module.exports = { controller, service, validation, model, routes };
