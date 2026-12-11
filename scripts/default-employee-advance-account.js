/* eslint-disable no-await-in-loop, no-restricted-syntax */
/**
 * Fill missing/empty employee-advance mappings; never overwrite an admin's selection.
 * node scripts/default-employee-advance-account.js             dry run
 * node scripts/default-employee-advance-account.js --apply     apply
 */
process.env.SKIP_MIGRATION_ON_IMPORT = '1';
const mongoose = require('mongoose');
const { AccountMapping } = require('../src/modules/setting/setting.model');
const { Account } = require('../src/modules/account/account.model');
const { Site } = require('../src/models/site.model');
const { DEFAULT_ACCOUNT_MAPPINGS } = require('../src/modules/setting/setting.service');
const { assertPostableAccounts } = require('../src/modules/account/account.hierarchy');
const { isAdvanceAccount } = require('../src/modules/pettyCash/pettyCashAdvance.accounting');

const fillDefaultAdvanceMappings = async ({ apply = false } = {}) => {
  const { accountNumber, ...defaults } = DEFAULT_ACCOUNT_MAPPINGS.find((mapping) => mapping.key === 'petty_cash_advance');
  const counts = { eligible: 0, changed: 0, configured: 0, unavailable: 0 };
  const sites = await Site.find();
  for (const site of sites) {
    const filter = { site: site._id, key: defaults.key, deleted: false };
    const existing = await AccountMapping.findOne(filter).setOptions({ autopopulate: false });
    if (existing && existing.account) {
      counts.configured += 1;
    } else {
      const account = await Account.findOne({ site: site._id, accountNumber });
      if (!isAdvanceAccount(account)) {
        counts.unavailable += 1;
      } else {
        await assertPostableAccounts([account._id]);
        counts.eligible += 1;
        if (apply) {
          const result = existing
            ? await AccountMapping.updateOne(
                { _id: existing._id, account: null, deleted: false },
                { $set: { account: account._id } }
              )
            : await AccountMapping.updateOne(
                filter,
                {
                  $setOnInsert: { ...defaults, site: site._id, account: account._id },
                },
                { upsert: true, runValidators: true }
              );
          counts.changed += (result.modifiedCount || 0) + (result.upsertedCount || 0);
        }
      }
    }
  }
  return counts;
};

if (require.main === module) {
  const config = require('../src/config/config'); // eslint-disable-line global-require
  const apply = process.argv.includes('--apply');
  mongoose
    .connect(config.mongoose.url, config.mongoose.options)
    .then(async () => {
      const counts = await fillDefaultAdvanceMappings({ apply });
      console.log(`Employee advance default 1-10110 (${apply ? 'apply' : 'dry run'}): ${JSON.stringify(counts)}`);
    })
    .catch((error) => {
      console.error('Failed to fill employee advance defaults:', error.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = { fillDefaultAdvanceMappings };
