const controller = require('./account.controller');
const service = require('./account.service');
const validation = require('./account.validations');
const model = require('./account.model');
const modelDraft = require('./accountDraft.model');
const modelDraftLog = require('./accountDraftLog.model');
const routes = require('./account.routes');

const AccountModule = {
  controller,
  service,
  validation,
  model,
  modelDraft,
  modelDraftLog,
  routes,
};

module.exports = AccountModule;
