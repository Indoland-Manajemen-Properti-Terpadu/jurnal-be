const controller = require('./generalLedger.controller');
const service = require('./generalLedger.service');
const routes = require('./generalLedger.routes');
const validations = require('./generalLedger.validations');

const GeneralLedgerModule = {
  controller,
  service,
  routes,
  validations,
};

module.exports = GeneralLedgerModule;
