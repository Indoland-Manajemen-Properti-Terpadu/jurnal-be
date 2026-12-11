const controller = require('./approval.controller');
const service = require('./approval.service');
const validation = require('./approval.validations');
const routes = require('./approval.routes');
const engine = require('./approval.engine');
const catalog = require('./approval.catalog');
const { ApprovalRule } = require('./approval.model');
const { ApprovalGrant } = require('./approvalGrant.model');

const ApprovalModule = {
  controller,
  service,
  validation,
  routes,
  engine,
  catalog,
  model: { ApprovalRule, ApprovalGrant },
};

module.exports = ApprovalModule;
