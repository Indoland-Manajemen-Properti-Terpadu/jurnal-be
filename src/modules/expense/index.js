const controller = require('./expense.controller');
const service = require('./expense.service');
const validation = require('./expense.validations');
const model = require('./expense.model');
const paymentModel = require('./expensePayment.model');
const routes = require('./expense.routes');
const constant = require('./expense.constant');

module.exports = { controller, service, validation, model, paymentModel, routes, constant };
