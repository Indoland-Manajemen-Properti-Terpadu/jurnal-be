const controller = require('./companyProfile.controller');
const service = require('./companyProfile.service');
const validation = require('./companyProfile.validations');
const model = require('./companyProfile.model');
const routes = require('./companyProfile.routes');

module.exports = { controller, service, validation, model, routes };
