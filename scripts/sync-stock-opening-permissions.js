/* eslint-disable no-restricted-syntax, no-await-in-loop, no-continue */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { MENU, ACCESS_ROLE_DEFAULT } = require('../src/constant/roles');
const catalog = require('../src/modules/stock/opening.menu');

const ids = [MENU.STOCK_OPENING, MENU.STOCK_OPENING_APPROVAL];
const rights = ['create', 'read', 'update', 'delete'];

const sync = async (db, session) => {
  const options = { session };
  const menus = db.collection('menus');
  const roles = db.collection('accessroles');
  const permissions = db.collection('menuaccessrolepermissions');
  const menuIds = {};
  for (const menuId of ids) {
    const definition = catalog.find((item) => item.menuId === menuId);
    if (!definition) throw new Error(`Missing stock opening menu ${menuId}`);
    const result = await menus.findOneAndUpdate(
      { menuId },
      { $set: { ...definition, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { ...options, upsert: true, returnDocument: 'after' }
    );
    menuIds[menuId] = result._id;
  }
  const allRoles = await roles.find({}, options).toArray();
  const stock = await menus.findOne({ menuId: MENU.STOCK }, options);
  const defaults = {
    [ACCESS_ROLE_DEFAULT.SUPERADMIN]: { opening: { create: true, read: true, delete: true }, approval: { update: true } },
    [ACCESS_ROLE_DEFAULT.ACCOUNTANT]: { opening: { create: true, read: true, delete: true } },
    [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER]: { opening: { read: true }, approval: { update: true } },
    [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE]: { opening: { create: true, read: true, delete: true } },
  };
  for (const role of allRoles) {
    const currentIds = role.menuAccessRolePermission || [];
    const current = await permissions.find({ _id: { $in: currentIds } }, options).toArray();
    const parent = current.find((item) => String(item.menu) === String(stock?._id));
    const desired = role.isDefault ? defaults[role.name] || {} : {};
    const replacements = [];
    for (const menuId of ids) {
      const rule = menuId === MENU.STOCK_OPENING ? desired.opening : desired.approval;
      const attached = current.find((item) => String(item.menu) === String(menuIds[menuId]));
      // Initialize custom roles from Stock once; later changes by administrators take precedence.
      if (!role.isDefault && attached) continue;
      const source = rule || (menuId === MENU.STOCK_OPENING && !role.isDefault ? parent : null);
      if (!source) continue;
      const definition = catalog.find((item) => item.menuId === menuId);
      const target = Object.fromEntries(
        rights.map((right) => [right, Boolean(source[right] && definition.enabled.includes(right[0]))])
      );
      if (attached && rights.every((right) => attached[right] === target[right])) continue;
      const inserted = await permissions.insertOne(
        { menu: menuIds[menuId], ...target, createdAt: new Date(), updatedAt: new Date() },
        options
      );
      replacements.push({ old: attached?._id, next: inserted.insertedId });
    }
    if (replacements.length) {
      const removed = new Set(replacements.map((entry) => String(entry.old)).filter(Boolean));
      await roles.updateOne(
        { _id: role._id },
        {
          $set: {
            menuAccessRolePermission: [
              ...currentIds.filter((id) => !removed.has(String(id))),
              ...replacements.map((entry) => entry.next),
            ],
          },
        },
        options
      );
    }
  }
};

const main = async () => {
  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoIndex: false });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => sync(mongoose.connection.db, session));
  } finally {
    await session.endSession();
    await mongoose.disconnect();
  }
};

main().catch(() => {
  // Connection errors may include credentials; keep deployment logs free of the raw error.
  process.stderr.write('Stok Awal permission sync failed; check connectivity and role data.\n');
  process.exitCode = 1;
});
