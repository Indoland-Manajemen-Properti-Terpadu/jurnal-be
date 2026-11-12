const controller = require('./budget.controller');
const service = require('./budget.service');
const routes = require('./budget.routes');
// CRUD of the budgets at /v1/budgets; `routes` are the reports at /v1/reports
const crudRoutes = require('./budget.crud.routes');
const validations = require('./budget.validations');
const model = require('./budget.model');

module.exports = { controller, service, routes, crudRoutes, validations, model };
