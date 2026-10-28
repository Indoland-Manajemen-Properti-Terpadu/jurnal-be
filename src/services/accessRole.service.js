const httpStatus = require('http-status');
const { AccessRole } = require('../models');
const ApiError = require('../utils/ApiError');

const getAccessRoleByIdBySiteId = async (id, site) => {
  return AccessRole.findOne({ _id: id, site });
};

const getAccessRoles = async (filter, options) => {
  return AccessRole.find(filter, options).select();
};

const getAccessRolesDetail = async ({ id, site }, options) => {
  const accessRole = await AccessRole.findOne({ _id: id }, options);
  if (!accessRole) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  if (!!accessRole.site && String(accessRole.site._id ?? accessRole.site) !== String(site)) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  return accessRole;
};

const createAdditionalAccessRoles = async (accessRole) => {
  return AccessRole.create(accessRole);
};

const deleteAccessRole = async (id) => {
  return AccessRole.deleteOne({ _id: id });
};

module.exports = {
  deleteAccessRole,
  getAccessRoles,
  getAccessRolesDetail,
  getAccessRoleByIdBySiteId,
  createAdditionalAccessRoles,
};
