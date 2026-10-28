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
  if (filter.isDefault === false) filter.site = req.site.id;
  if (filter.isDefault === undefined) {
    filter.$or = [
      {
        site: req.site.id,
      },
      {
        isDefault: true,
      },
    ];
  }
  const result = await accessRoleService.getAccessRoles(filter);
  res.send(result);
});

const getAccessRoleDetail = catchAsync(async (req, res) => {
  const { id } = pick(req.params, ['id']);
  const result = await accessRoleService.getAccessRolesDetail({ id, site: req.site.id });
  res.send(result);
});

/**
 * Create one permission document per existing menu. Menus missing from the input
 * get all flags `false`, so the matrix is always complete.
 * @param {Array} menuAccessRolePermission - `[{ menuId, create, read, update, delete }]`
 */
const createPermissionsForAllMenus = async (menuAccessRolePermission) => {
  const menus = await menuService.getMenus();
  const menuIds = menus.map(fieldMap('id', 'menuId'));

  // Create objects keyed by menuId and merge them
  const keyedMenuIds = _.keyBy(menuIds, 'menuId');
  const keyedPermissions = _.keyBy(menuAccessRolePermission, 'menuId');
  const merged = _.merge(keyedMenuIds, keyedPermissions);

  const newMenuRolePermission = _.map(_.values(merged), (e) => ({
    ..._.pick(e, Object.values(ACCESS_METHOD)),
    menu: e.id,
  }));

  return menuAccessRolePermissionService.createMenuAccessRolePermission(newMenuRolePermission);
};

const createAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { description, name, menuAccessRolePermission } = req.body;

  const newPermission = await createPermissionsForAllMenus(menuAccessRolePermission);

  let accessRole;
  try {
    accessRole = await accessRoleService.createAdditionalAccessRoles({
      name,
      description,
      site: req.site.id,
      menuAccessRolePermission: newPermission.map(idMap),
    });
  } catch (error) {
    // do not leave orphan permissions behind
    await menuAccessRolePermissionService.deleteManyIds(newPermission.map(idMap));
    throw error;
  }

  res.send(accessRole);
});

const updateAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { params, body: _body } = req;
  const { description, name, menuAccessRolePermission, id } = _.merge(params, _body);

  const accessRole = await accessRoleService.getAccessRoleByIdBySiteId(id, req.site.id);
  if (!accessRole) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  const existingMenuPermissionIds = accessRole.menuAccessRolePermission.map(idMap);

  // Create-then-swap: the new permissions are created first and the old ones are only
  // deleted once the role points to the new set, so a failure never leaves the role
  // without permissions.
  const newPermission = await createPermissionsForAllMenus(menuAccessRolePermission);
  const newPermissionIds = newPermission.map(idMap);

  try {
    Object.assign(accessRole, { name, description, menuAccessRolePermission: newPermissionIds });
    await accessRole.save();
  } catch (error) {
    await menuAccessRolePermissionService.deleteManyIds(newPermissionIds);
    throw error;
  }

  if (existingMenuPermissionIds.length > 0) {
    await menuAccessRolePermissionService.deleteManyIds(existingMenuPermissionIds);
  }

  res.send(accessRole);
});

module.exports = {
  getAccessRoles,
  getAccessRoleDetail,
  createAdditionalAccessRoles,
  updateAdditionalAccessRoles,
};
