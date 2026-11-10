/**
 * Read-only: shows why a user gets "Forbidden Access Role" on a menu.
 * Usage: node scripts/check-user-menu-access.js <name or email> [menuId ...]
 * Defaults to JP-GL and JP-GL-PL. Uses MONGODB_URL of the environment (.env), changes nothing.
 */
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, security/detect-non-literal-regexp */
require('dotenv').config();
const mongoose = require('mongoose');

const [search, ...menuArgs] = process.argv.slice(2);
const menuIds = menuArgs.length ? menuArgs : ['JP-GL', 'JP-GL-PL'];

const flags = (p) => (p ? ['create', 'read', 'update', 'delete'].map((k) => (p[k] ? k[0] : '-')).join('') : 'MISSING');

(async () => {
  if (!search) throw new Error('Usage: node scripts/check-user-menu-access.js <name or email> [menuId ...]');
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 8000 });
  const { db } = mongoose.connection;
  console.log('database:', db.databaseName);

  const menus = await db
    .collection('menus')
    .find({ menuId: { $in: menuIds } })
    .toArray();
  menuIds.forEach((id) =>
    console.log(
      `menu ${id} in database:`,
      menus.some((m) => m.menuId === id)
    )
  );

  const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const users = await db
    .collection('users')
    .find({ $or: [{ name: rx }, { email: rx }, { username: rx }] })
    .toArray();
  if (!users.length) console.log('no user matches', search);

  for (const user of users) {
    console.log(`\nuser ${user.name || user.email} (role: ${user.role})`);
    const roles = await db
      .collection('accessroles')
      .find({ _id: { $in: user.accessRole || [] } })
      .toArray();
    if (!roles.length) console.log('  no access role assigned');
    for (const role of roles) {
      const perms = await db
        .collection('menuaccessrolepermissions')
        .find({ _id: { $in: role.menuAccessRolePermission || [] } })
        .toArray();
      const rights = menus.map((m) => {
        const perm = perms.find((p) => String(p.menu) === String(m._id));
        return `${m.menuId}=${flags(perm)}`;
      });
      console.log(`  role "${role.name}" (default: ${!!role.isDefault}) -> ${rights.join('  ')}`);
    }
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
