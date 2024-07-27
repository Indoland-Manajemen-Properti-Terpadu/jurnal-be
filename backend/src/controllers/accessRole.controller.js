/* eslint-disable import/no-extraneous-dependencies */
const _ = require('lodash');
const catchAsync = require('../utils/catchAsync');
const { accessRoleService, menuService, menuAccessRolePermissionService } = require('../services');
const pick = require('../utils/pick');
const { fieldMap, idMap } = require('../utils/arrayMap');
const { ACCESS_METHOD } = require('../constant/roles');

const getAccessRoles = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['isDefault']);
  if (!filter.isDefault) filter.site = req.site.id;
  const result = await accessRoleService.getAccessRoles(filter);
  res.send(result);
});

const createAdditionalAccessRoles = catchAsync(async (req, res) => {
  const { name, menuAccessRolePermission } = req.body;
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
    site: req.site.id,
    menuAccessRolePermission: newPermission.map(idMap),
  });

  res.send(accessRole);
});

module.exports = {
  getAccessRoles,
  createAdditionalAccessRoles,
};
