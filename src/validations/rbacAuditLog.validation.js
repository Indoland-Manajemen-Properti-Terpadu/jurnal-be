const Joi = require('joi');
const { RBAC_AUDIT_ACTION } = require('../models/rbacAuditLog.model');

const getRbacAuditLogs = {
  query: Joi.object().keys({
    action: Joi.string().valid(...Object.values(RBAC_AUDIT_ACTION)),
    targetType: Joi.string().valid('User', 'AccessRole'),
    targetId: Joi.string(),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

module.exports = { getRbacAuditLogs };
