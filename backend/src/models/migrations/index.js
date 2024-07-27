const { validate } = require('./migration.model');
// const dummyMigration = require('./dummy.migration');
const menuMigration = require('./menu.migration');
const menuAccessRolePermission = require('./menuAccessRolePermission.migration');

const startMigration = validate(async () => {
  // dummyMigration();
  // Menu
  menuMigration.migrate();
  // MenuAccessRolePermission, AccessRole
  menuAccessRolePermission.migrate();
});

startMigration();
