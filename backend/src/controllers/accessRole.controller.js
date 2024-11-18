/* eslint-disable import/no-extraneous-dependencies */
const _ = require('lodash');
const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { accessRoleService, menuService, menuAccessRolePermissionService } = require('../services');
const pick = require('../utils/pick');
const { fieldMap, idMap } = require('../utils/arrayMap');
const { ACCESS_METHOD } = require('../constant/roles');
const ApiError = require('../utils/ApiError');

const getAccessRoles = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['isDefault']);
  if (!filter.isDefault) filter.site = req.site.id;
  const result = await accessRoleService.getAccessRoles(filter);
  res.send(result);
});

const getAccessRoleDetail = catchAsync(async (req, res) => {
  const { id } = pick(req.params, ['id']);
  const result = await accessRoleService.getAccessRolesDetail({ id, site: req.site.id });
  res.send(result);
});

const createAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { body } = req;
  const { description, name, menuAccessRolePermission } = body;
  const menus = await menuService.getMenus({
    menuId: {
      $in: menuAccessRolePermission.map(fieldMap('menuId')),
    },
  });
  const menuIds = menus.map(fieldMap('id', 'menuId'));

  // Create objects keyed by menuId
  const keyedMenuIds = _.keyBy(menuIds, 'menuId');
  const keyedPermissions = _.keyBy(menuAccessRolePermission, 'menuId');

  // Merge the keyed objects
  const merged = _.merge(keyedMenuIds, keyedPermissions);

  // Convert the merged object back to an array
  const newMenuRolePermission = _.map(_.values(merged), (e) => ({
    ..._.pick(e, Object.values(ACCESS_METHOD)),
    menu: e.id,
  }));

  const newPermission = await menuAccessRolePermissionService.createMenuAccessRolePermission(newMenuRolePermission);

  const accessRole = await accessRoleService.createAdditionalAccessRoles({
    name,
    description,
    site: req.site.id,
    menuAccessRolePermission: newPermission.map(idMap),
  });

  res.send(accessRole);
});

const updateAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { params, body: _body } = req;
  const body = _.merge(params, _body);
  const { description, name, menuAccessRolePermission, id } = body;

  // --- remove old permission
  // ----- find existing permission id on menuAccessRolePermission
  const accessRole = await accessRoleService.getAccessRoleByIdBySiteId(id, req.site.id);
  if (!accessRole) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  const existingMenuPermissionIds = accessRole.menuAccessRolePermission.map(idMap);
  if (existingMenuPermissionIds.length > 0) {
    const deleteExisting = await menuAccessRolePermissionService.deleteManyIds(existingMenuPermissionIds);
    if (deleteExisting.deletedCount !== existingMenuPermissionIds.length)
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Error Update Existing Menu Role Permission');
  }

  //
  const menus = await menuService.getMenus({
    menuId: {
      $in: menuAccessRolePermission.map(fieldMap('menuId')),
    },
  });
  const menuIds = menus.map(fieldMap('id', 'menuId'));
  // Create objects keyed by menuId
  const keyedMenuIds = _.keyBy(menuIds, 'menuId');
  const keyedPermissions = _.keyBy(menuAccessRolePermission, 'menuId');
  // Merge the keyed objects
  const merged = _.merge(keyedMenuIds, keyedPermissions);

  // Convert the merged object back to an array
  const newMenuRolePermission = _.map(_.values(merged), (e) => ({
    ..._.pick(e, Object.values(ACCESS_METHOD)),
    menu: e.id,
  }));
  const newPermission = await menuAccessRolePermissionService.createMenuAccessRolePermission(newMenuRolePermission);

  const updatedBody = {
    name,
    description,
    menuAccessRolePermission: newPermission.map(idMap),
  };
  Object.assign(accessRole, updatedBody);
  await accessRole.save();

  res.send(accessRole);
});

module.exports = {
  getAccessRoles,
  getAccessRoleDetail,
  createAdditionalAccessRoles,
  updateAdditionalAccessRoles,
};
