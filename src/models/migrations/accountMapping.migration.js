/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { AccountMapping } = require('../../modules/setting/setting.model');
const { Account } = require('../../modules/account/account.model');
const { Site } = require('../site.model');
const { DEFAULT_ACCOUNT_MAPPINGS } = require('../../modules/setting/setting.service');

const migrate = async () => {
  try {
    console.log('Start migration Account Mappings...');
    const sites = await Site.find();

    for (const site of sites) {
      for (const mapping of DEFAULT_ACCOUNT_MAPPINGS) {
        const existing = await AccountMapping.findOne({ key: mapping.key, site: site._id });
        if (!existing) {
          const account = mapping.accountNumber
            ? await Account.findOne({
                accountNumber: mapping.accountNumber,
                site: site._id,
                level: { $ne: 'header' },
                'subAccount.0': { $exists: false },
              })
            : null;
          await AccountMapping.create({
            site: site._id,
            key: mapping.key,
            label: mapping.label,
            group: mapping.group,
            isDebit: mapping.isDebit,
            account: account ? account._id : null,
          });
          console.log(`  Account mapping "${mapping.label}" -> ${account ? account.name : 'null'} (site: ${site.name})`);
        } else if (existing.group !== mapping.group) {
          existing.group = mapping.group;
          await existing.save();
          console.log(`  Account mapping "${mapping.label}" group updated to ${mapping.group} (site: ${site.name})`);
        }
      }
    }

    console.log('End migration Account Mappings');
  } catch (e) {
    console.error('Error migrating account mappings:', e);
  }
};

module.exports = { migrate };
