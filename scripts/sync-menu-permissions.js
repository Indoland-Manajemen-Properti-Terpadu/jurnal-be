/* eslint-disable no-console */
/**
 * Put the menu catalog and the role permissions of the code into the database of the environment (.env), and nothing
 * else: no test users, no other migration, no MIGRATION_VERSION gate. Use it after a release added a menu
 * (e.g. `JP-GL-PL` Profit & Loss). Default roles (Super Admin, Accountant, ...) get the rights of
 * `menuAccessRolePermission.migration.js`; custom roles get the new sub menu with the rights they already have on its
 * parent menu. Running it twice changes nothing.
 *
 *   node scripts/sync-menu-permissions.js
 */
process.env.SKIP_MIGRATION_ON_IMPORT = '1';
const mongoose = require('mongoose');
const config = require('../src/config/config');
// load the models first, like the app does: the migration files import each other through it
require('../src/models');
const menuMigration = require('../src/models/migrations/menu.migration');
const menuAccessRolePermissionMigration = require('../src/models/migrations/menuAccessRolePermission.migration');

(async () => {
  await mongoose.connect(config.mongoose.url, config.mongoose.options);
  console.log('database:', mongoose.connection.db.databaseName);
  await menuMigration.migrate();
  await menuAccessRolePermissionMigration.migrate();
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
