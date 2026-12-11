/* eslint-disable import/no-extraneous-dependencies */
const _ = require('lodash');
const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const {
  accessRoleService,
  menuService,
  menuAccessRolePermissionService,
  userService,
  rbacAuditLogService,
} = require('../services');

const { RBAC_AUDIT_ACTION, summarizeRole } = rbacAuditLogService;
const pick = require('../utils/pick');
const { fieldMap, idMap } = require('../utils/arrayMap');
const { ACCESS_METHOD } = require('../constant/roles');
const ApiError = require('../utils/ApiError');
const { findExceedingRights } = require('../utils/permissionRights');
const approvalService = require('../modules/approval/approval.service');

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
  // rights that Alur Persetujuan gave this role: shown locked in the matrix, changed only there
  const approvalGrants = await approvalService.getGrantsOfRole(req.site.id, id);
  res.send({ ...result.toJSON(), approvalGrants });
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

/**
 * A role can never grant more than the person saving it holds.
 * `alreadyGranted` are the current permissions of the role, which are not new grants.
 */
const assertCanGrant = (menuAccessRolePermission, actor, alreadyGranted = []) => {
  const exceeding = findExceedingRights(menuAccessRolePermission, actor, alreadyGranted);
  if (exceeding.length > 0) {
    throw new ApiError(
      httpStatus.FORBIDDEN,
      `You cannot grant rights you do not have (${exceeding.slice(0, 3).join(', ')}${exceeding.length > 3 ? ', ...' : ''})`
    );
  }
};

const createAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { description, name, menuAccessRolePermission } = req.body;
  assertCanGrant(menuAccessRolePermission, req.user);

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

  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.ROLE_CREATE,
    targetType: 'AccessRole',
    targetId: accessRole.id,
    targetName: name,
    after: summarizeRole({ name, description, permissions: menuAccessRolePermission }),
  });

  res.send(accessRole);
});

const updateAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { params, body: _body } = req;
  const { description, name, menuAccessRolePermission, id } = _.merge(params, _body);

  const accessRole = await accessRoleService.getAccessRoleByIdBySiteId(id, req.site.id);
  if (!accessRole) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  assertCanGrant(menuAccessRolePermission, req.user, accessRole.menuAccessRolePermission);
  const existingMenuPermissionIds = accessRole.menuAccessRolePermission.map(idMap);
  const before = summarizeRole({
    name: accessRole.name,
    description: accessRole.description,
    permissions: accessRole.menuAccessRolePermission,
  });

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

  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.ROLE_UPDATE,
    targetType: 'AccessRole',
    targetId: accessRole.id,
    targetName: name,
    before,
    after: summarizeRole({ name, description, permissions: menuAccessRolePermission }),
  });

  res.send(accessRole);
});

const deleteAccessRole = catchAsync(async (req, res) => {
  const { id } = req.params;

  // default roles have no site, so they can never be found (and deleted) here
  const accessRole = await accessRoleService.getAccessRoleByIdBySiteId(id, req.site.id);
  if (!accessRole) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Access Role not found');
  }
  if ((await userService.countUsersByAccessRole(id)) > 0) {
    throw new ApiError(httpStatus.CONFLICT, 'Access Role is still assigned to users');
  }
  if (await approvalService.isRoleUsed(req.site.id, id)) {
    throw new ApiError(httpStatus.CONFLICT, 'Role masih dipakai pada Alur Persetujuan. Keluarkan dulu dari pengaturan itu');
  }

  const before = summarizeRole({
    name: accessRole.name,
    description: accessRole.description,
    permissions: accessRole.menuAccessRolePermission,
  });
  const permissionIds = accessRole.menuAccessRolePermission.map(idMap);

  await accessRoleService.deleteAccessRole(id);
  if (permissionIds.length > 0) {
    await menuAccessRolePermissionService.deleteManyIds(permissionIds);
  }

  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.ROLE_DELETE,
    targetType: 'AccessRole',
    targetId: id,
    targetName: accessRole.name,
    before,
  });

  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  getAccessRoles,
  getAccessRoleDetail,
  createAdditionalAccessRoles,
  updateAdditionalAccessRoles,
  deleteAccessRole,
};
