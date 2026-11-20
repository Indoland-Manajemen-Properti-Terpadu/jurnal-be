const controller = require('./department.controller');
const service = require('./department.service');
const validation = require('./department.validations');
const model = require('./department.model');
const routes = require('./department.routes');

module.exports = { controller, service, validation, model, routes };
