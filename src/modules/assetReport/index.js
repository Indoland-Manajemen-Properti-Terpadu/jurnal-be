const controller = require('./assetReport.controller');
const service = require('./assetReport.service');
const validation = require('./assetReport.validations');
const model = require('./assetReport.model');
const routes = require('./assetReport.routes');
const constant = require('./assetReport.constant');

const AssetReportModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = AssetReportModule;
