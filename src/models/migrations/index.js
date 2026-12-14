const mongoose = require('mongoose');
const { validate } = require('./migration.model');
const config = require('../../config/config');
const logger = require('../../config/logger');

// const dummyMigration = require('./dummy.migration');
const menuMigration = require('./menu.migration');
const menuAccessRolePermissionMigration = require('./menuAccessRolePermission.migration');
const testUserRoleMigration = require('./testUserRole.migration');
const categoryAccount = require('./category_account.migration');
// const contraAccount = require('./contraAccount.migration');
// const coaMigration = require('./coa.migration');
const configM = require('./config.migration');
const trxUpdateM = require('./transactionUpdate.migration');
const bankMasterMigration = require('./bankMaster.migration');
const paymentTermMigration = require('./paymentTerm.migration');
const depositMonthlyAccountMigration = require('./depositMonthlyAccount.migration');
const paymentMethodMigration = require('./paymentMethod.migration');
const accountMappingMigration = require('./accountMapping.migration');
const cashAdvanceAccountsMigration = require('./cashAdvanceAccounts.migration');
const approvalRuleMigration = require('./approvalRule.migration');
const pettyCashApprovalDocsMigration = require('./pettyCashApprovalDocs.migration');
const productMasterMigration = require('./productMaster.migration');
const saleAdjustedAmountMigration = require('./saleAdjustedAmount.migration');
const userExternalIndexMigration = require('./userExternalIndex.migration');
const pettyCashAdvanceSortMigration = require('./pettyCashAdvanceSort.migration');
const journalAuditApiActorMigration = require('./journalAuditApiActor.migration');
const saleCreatedByApiMigration = require('./saleCreatedByApi.migration');
const accountBankAndCashMigration = require('./accountBankAndCash.migration');
const assetCalendarScheduleMigration = require('./assetCalendarSchedule.migration');
const accountHeaderAccessMigration = require('./accountHeaderAccess.migration');
const pettyCashEvidenceIndexMigration = require('./pettyCashEvidenceIndex.migration');

const startMigration = validate(async () => {
  console.log('--- Running Migrations ---');

  // dummyMigration();
  // Menu
  await menuMigration.migrate();
  // MenuAccessRolePermission, AccessRole
  await menuAccessRolePermissionMigration.migrate();
  await pettyCashEvidenceIndexMigration.migrate();
  // User
  await testUserRoleMigration.migrate();
  // Category account
  await categoryAccount.migrate();
  // await contraAccount.migrate();
  // COA - Category Account & Account dari COA.csv
  // await coaMigration.migrate();
  await configM.migrate();
  await trxUpdateM.migrate();
  await bankMasterMigration.runBankMigration();
  await paymentTermMigration.migrate();
  // the Deposit Monthly payment method and account mapping point at this account
  await depositMonthlyAccountMigration.migrate();
  await paymentMethodMigration.migrate();
  await cashAdvanceAccountsMigration.migrate();
  await accountMappingMigration.migrate();
  await productMasterMigration.migrate();
  await saleAdjustedAmountMigration.migrate();
  // the User index must be fixed before users are created
  await userExternalIndexMigration.migrate();
  await pettyCashAdvanceSortMigration.migrate();
  await journalAuditApiActorMigration.migrate();
  // must run after the actor rename: it matches audit logs on the current actor value
  await saleCreatedByApiMigration.migrate();
  await accountBankAndCashMigration.migrate();
  await assetCalendarScheduleMigration.migrate();
  await accountHeaderAccessMigration.migrate();
  // after the roles are migrated: the rules refer to the default roles by name
  await approvalRuleMigration.migrate();
  // petty cash documents that were waiting for the old hardcoded levels wait against the plan of the rule
  await pettyCashApprovalDocsMigration.migrate();

  console.log('--- All Migrations Finished ---');
});

if (require.main === module) {
  // Lakukan koneksi ke MongoDB sebelum menjalankan migrasi
  mongoose
    .connect(config.mongoose.url, config.mongoose.options)
    .then(async () => {
      logger.info('Connected to MongoDB for Migration');
      await startMigration();
      process.exit(0); // Keluar dari proses setelah selesai
    })
    .catch((err) => {
      logger.error('Could not connect to MongoDB:', err);
      process.exit(1);
    });
} else if (!process.env.SKIP_MIGRATION_ON_IMPORT) {
  // scripts that need only one migration set the flag, so that importing the models does not run all of them
  startMigration();
}
