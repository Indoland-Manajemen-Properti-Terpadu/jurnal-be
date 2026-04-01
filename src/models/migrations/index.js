const { validate } = require('./migration.model');
// const dummyMigration = require('./dummy.migration');
const menuMigration = require('./menu.migration');
const menuAccessRolePermissionMigration = require('./menuAccessRolePermission.migration');
const testUserRoleMigration = require('./testUserRole.migration');
const categoryAccount = require('./category_account.migration');
const contraAccount = require('./contraAccount.migration');
const coaMigration = require('./coa.migration');
const configM = require('./config.migration');
const contactM = require('../../modules/contact/dtos/migrations/migrate.masterData');
const trxUpdateM = require('./transactionUpdate.migration');

const startMigration = validate(async () => {
  // dummyMigration();
  // Menu
  await menuMigration.migrate();
  // MenuAccessRolePermission, AccessRole
  await menuAccessRolePermissionMigration.migrate();
  // User
  await testUserRoleMigration.migrate();
  // Category account
  // await categoryAccount.migrate();
  // await contraAccount.migrate();
  // COA - Category Account & Account dari COA.csv
  await coaMigration.migrate();
  await configM.migrate();
  await contactM.migrate();
  await trxUpdateM.migrate();
});

startMigration();
