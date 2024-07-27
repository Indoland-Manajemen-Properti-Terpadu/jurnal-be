const { AccessRole } = require('../models');

const getAccessRoles = async (filter, options) => {
  return AccessRole.find(filter, options).select();
};

const createAdditionalAccessRoles = async (accessRole) => {
  return AccessRole.create(accessRole);
};

module.exports = {
  getAccessRoles,
  createAdditionalAccessRoles,
};
