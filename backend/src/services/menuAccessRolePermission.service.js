const { MenuAccessRolePermission } = require('../models');

const createMenuAccessRolePermission = (menuAccessRolePermissions) => {
  return MenuAccessRolePermission.create(menuAccessRolePermissions);
};

module.exports = { createMenuAccessRolePermission };
