/* eslint-disable no-restricted-syntax, no-await-in-loop, no-continue */
const { ACCESS_ROLE_DEFAULT } = require('../../src/constant/roles');
const resetMenus = require('../../src/modules/transactionReset/transactionReset.menu');

const sameIds = (a, b) => JSON.stringify(a.map(String)) === JSON.stringify(b.map(String));
const deleteOnly = (permission) =>
  permission.delete === true && !permission.create && !permission.read && !permission.update;

/**
 * Sync only the two reset menus and their default Super Admin delete rights.
 * Never modify users, other menus/roles, or shared permission documents.
 * The caller supplies a transaction for apply; dry-run performs no writes.
 */
const syncResetPermissions = async (db, session, { apply = false } = {}) => {
  if (apply && !session) throw new Error('Applying reset permissions requires a transaction');
  const options = session ? { session } : {};
  const roles = await db
    .collection('accessroles')
    .find({ name: ACCESS_ROLE_DEFAULT.SUPERADMIN, isDefault: true }, options)
    .toArray();
  if (roles.length !== 1) throw new Error('Expected exactly one default Super Admin role');
  const [role] = roles;
  const originalIds = role.menuAccessRolePermission || [];
  let rolePermissionIds = [...originalIds];
  const permissions = await db
    .collection('menuaccessrolepermissions')
    .find({ _id: { $in: originalIds } }, options)
    .toArray();
  const report = { apply, menus: [], roleUpdated: false };
  for (const definition of resetMenus) {
    const menu = await db.collection('menus').findOne({ menuId: definition.menuId }, options);
    const attached = menu ? permissions.filter((item) => String(item.menu) === String(menu._id)) : [];
    const correct = attached.find(deleteOnly);
    const catalogChanged =
      !menu || Object.entries(definition).some(([key, value]) => JSON.stringify(menu[key]) !== JSON.stringify(value));
    const permissionChanged = !correct || attached.length !== 1;
    report.menus.push({
      menuId: definition.menuId,
      createMenu: !menu,
      updateMenu: !!menu && catalogChanged,
      grantDelete: permissionChanged,
    });
    if (!apply) {
      report.roleUpdated = report.roleUpdated || permissionChanged;
      continue;
    }
    let menuId = menu?._id;
    const now = new Date();
    if (!menu) {
      const inserted = await db.collection('menus').insertOne({ ...definition, createdAt: now, updatedAt: now }, options);
      menuId = inserted.insertedId;
    } else if (catalogChanged) {
      await db.collection('menus').updateOne({ _id: menuId }, { $set: { ...definition, updatedAt: now } }, options);
    }
    let permissionId = correct?._id;
    if (!correct) {
      // Always create a dedicated record: an old record may be shared with another role.
      const inserted = await db.collection('menuaccessrolepermissions').insertOne(
        {
          menu: menuId,
          create: false,
          read: false,
          update: false,
          delete: true,
          createdAt: now,
          updatedAt: now,
        },
        options
      );
      permissionId = inserted.insertedId;
    }
    const attachedIds = new Set(attached.map((item) => String(item._id)));
    if (permissionChanged) {
      rolePermissionIds = rolePermissionIds.filter((id) => !attachedIds.has(String(id)));
      rolePermissionIds.push(permissionId);
    }
  }
  if (apply && !sameIds(originalIds, rolePermissionIds)) {
    await db.collection('accessroles').updateOne(
      { _id: role._id, isDefault: true },
      {
        $set: { menuAccessRolePermission: rolePermissionIds, updatedAt: new Date() },
      },
      options
    );
    report.roleUpdated = true;
  }
  return report;
};

module.exports = { syncResetPermissions };
