const { validate } = require('./migration.model');
// const dummyMigration = require('./dummy.migration');
const menuMigration = require('./menu.migration');
const menuAccessRolePermissionMigration = require('./menuAccessRolePermission.migration');
const testUserRoleMigration = require('./testUserRole.migration');

const startMigration = validate(async () => {
  // dummyMigration();
  // Menu
  await menuMigration.migrate();
  // MenuAccessRolePermission, AccessRole
  await menuAccessRolePermissionMigration.migrate();
  // User
  await testUserRoleMigration.migrate();
});

startMigration();
