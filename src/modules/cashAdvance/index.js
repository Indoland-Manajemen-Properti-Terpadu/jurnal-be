const routes = require('./cashAdvance.routes');
const controller = require('./cashAdvance.controller');
const validation = require('./cashAdvance.validations');
const service = require('./cashAdvance.service');
const model = require('./cashAdvance.model');
const calc = require('./cashAdvance.calc');

module.exports = { routes, controller, validation, service, model, calc };
