const { AccessRole } = require('../models');

const getAccessRoleByIdBySiteId = async (id, site) => {
  return AccessRole.findOne({ _id: id, site });
};

const getAccessRoles = async (filter, options) => {
  return AccessRole.find(filter, options).select();
};

const createAdditionalAccessRoles = async (accessRole) => {
  return AccessRole.create(accessRole);
};

module.exports = {
  getAccessRoles,
  getAccessRoleByIdBySiteId,
  createAdditionalAccessRoles,
};
