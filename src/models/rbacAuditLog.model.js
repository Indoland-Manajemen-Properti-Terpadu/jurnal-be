const mongoose = require('mongoose');
const { toJSON, paginate } = require('./plugins');

const RBAC_AUDIT_ACTION = {
  USER_CREATE: 'USER_CREATE',
  USER_UPDATE: 'USER_UPDATE',
  USER_PASSWORD_CHANGE: 'USER_PASSWORD_CHANGE',
  ROLE_CREATE: 'ROLE_CREATE',
  ROLE_UPDATE: 'ROLE_UPDATE',
  ROLE_DELETE: 'ROLE_DELETE',
  APPROVAL_RULE_UPDATE: 'APPROVAL_RULE_UPDATE',
};

const rbacAuditLogSchema = mongoose.Schema(
  {
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      index: true,
    },
    action: {
      type: String,
      enum: Object.values(RBAC_AUDIT_ACTION),
      required: true,
    },
    actor: {
      id: String,
      name: String,
    },
    targetType: {
      type: String,
      enum: ['User', 'AccessRole', 'ApprovalRule'],
      required: true,
    },
    targetId: {
      type: String,
      index: true,
    },
    targetName: String,
    // snapshots never contain secrets (no passwords/tokens)
    before: mongoose.Schema.Types.Mixed,
    after: mongoose.Schema.Types.Mixed,
  },
  {
    timestamps: true,
  }
);

rbacAuditLogSchema.index({ site: 1, createdAt: -1 });

rbacAuditLogSchema.plugin(toJSON);
rbacAuditLogSchema.plugin(paginate);

/**
 * @typedef RbacAuditLog
 */
const RbacAuditLog = mongoose.model('RbacAuditLog', rbacAuditLogSchema);

module.exports = { RbacAuditLog, RBAC_AUDIT_ACTION };
