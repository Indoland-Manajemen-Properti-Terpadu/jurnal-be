const controller = require('./journal.controller');
const service = require('./journal.service');
const serviceDetail = require('./journalDetail.service');
const validation = require('./journal.validations');
const model = require('./journal.model');
const modelDetail = require('./journalDetail.model');
const routes = require('./journal.routes');
const auditLogModel = require('./journalAuditLog.model');
const auditLogService = require('./journalAuditLog.service');

const JournalModule = {
  controller,
  service,
  validation,
  model,
  serviceDetail,
  modelDetail,
  routes,
  auditLogModel,
  auditLogService,
};

module.exports = JournalModule;
