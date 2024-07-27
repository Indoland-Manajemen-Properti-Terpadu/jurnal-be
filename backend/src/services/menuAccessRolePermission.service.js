const { MenuAccessRolePermission } = require('../models');

const createMenuAccessRolePermission = (menuAccessRolePermissions) => {
  return MenuAccessRolePermission.create(menuAccessRolePermissions);
};

const deleteManyIds = async (ids) => {
  return MenuAccessRolePermission.deleteMany({ _id: { $in: ids } });
};

module.exports = { createMenuAccessRolePermission, deleteManyIds };
