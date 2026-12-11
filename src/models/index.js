/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
// const { Account } = require('./account.model');
const { AccessRole, Menu, MenuAccessRolePermission, UserAccessRole } = require('./roleMenus');
const { AppRoute } = require('./appRoutes.model');
const { RbacAuditLog } = require('./rbacAuditLog.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  // Account,
  MenuAccessRolePermission,
  UserAccessRole,
  AppRoute,
  RbacAuditLog,
};

require('./migrations');
