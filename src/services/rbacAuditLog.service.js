const { RbacAuditLog, RBAC_AUDIT_ACTION } = require('../models/rbacAuditLog.model');
const logger = require('../config/logger');

const idOf = (value) => String(value?._id ?? value?.id ?? value);

const crud = (p) => [p.create && 'c', p.read && 'r', p.update && 'u', p.delete && 'd'].filter(Boolean).join('');

/**
 * Compact, secret-free snapshot of a user
 */
const summarizeUser = (user) =>
  user
    ? {
        name: user.name,
        email: user.email,
        isActive: user.isActive !== false,
        proappsLinked: user.proapps_linked === true,
        externalUserId: user.external_user_id,
        externalSiteId: user.external_site_id,
        accessRole: (user.accessRole || []).map(idOf),
      }
    : undefined;

/**
 * Compact snapshot of an access role: only the granted rights, as `{ menuId: 'crud' }`.
 * Accepts populated permissions (`{ menu: { menuId } }`) or request input (`{ menuId }`).
 */
const summarizeRole = ({ name, description, permissions = [] } = {}) => ({
  name,
  description,
  permissions: permissions.reduce((acc, p) => {
    const menuId = p?.menu?.menuId || p?.menuId;
    const rights = crud(p || {});
    if (menuId && rights) acc[menuId] = rights;
    return acc;
  }, {}),
});

/**
 * Record an RBAC change. Best effort: a failure to write the log never fails the request.
 */
const record = async ({ req, action, targetType, targetId, targetName, before, after }) => {
  try {
    await RbacAuditLog.create({
      site: req.site?.id,
      action,
      actor: { id: req.user?.id ? String(req.user.id) : undefined, name: req.user?.name },
      targetType,
      targetId: targetId ? String(targetId) : undefined,
      targetName,
      before,
      after,
    });
  } catch (error) {
    logger.error(`Failed to write RBAC audit log (${action}): ${error.message}`);
  }
};

const queryLogs = (filter, options) => RbacAuditLog.paginate(filter, options);

module.exports = { RBAC_AUDIT_ACTION, summarizeUser, summarizeRole, record, queryLogs };
