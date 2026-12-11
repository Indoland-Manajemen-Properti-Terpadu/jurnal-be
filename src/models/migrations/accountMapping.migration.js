/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { AccountMapping } = require('../../modules/setting/setting.model');
const { Account } = require('../../modules/account/account.model');
const { Site } = require('../site.model');
const { DEFAULT_ACCOUNT_MAPPINGS } = require('../../modules/setting/setting.service');
const { assertPostableAccounts } = require('../../modules/account/account.hierarchy');
const { isAdvanceAccount } = require('../../modules/pettyCash/pettyCashAdvance.accounting');
const logger = require('../../config/logger');

/** Resolve a site's default without ever posting to a head or invalid employee-advance account. */
const findDefaultAccount = async (mapping, site) => {
  if (!mapping.accountNumber) return null;
  const account = await Account.findOne({
    accountNumber: mapping.accountNumber,
    site: site._id,
    level: { $ne: 'header' },
    'subAccount.0': { $exists: false },
  });
  if (mapping.key === 'petty_cash_advance') {
    if (!isAdvanceAccount(account)) {
      logger.warn('Default akun uang muka karyawan tidak tersedia atau tidak bisa diposting', {
        siteId: String(site._id),
        accountNumber: mapping.accountNumber,
      });
      return null;
    }
    await assertPostableAccounts([account._id]);
  }
  return account;
};

const migrate = async () => {
  try {
    console.log('Start migration Account Mappings...');
    const sites = await Site.find();

    for (const site of sites) {
      for (const mapping of DEFAULT_ACCOUNT_MAPPINGS) {
        const existing = await AccountMapping.findOne({ key: mapping.key, site: site._id }).setOptions({
          autopopulate: false,
        });
        const fillEmptyAdvance = mapping.key === 'petty_cash_advance' && existing && !existing.account;
        const account = !existing || fillEmptyAdvance ? await findDefaultAccount(mapping, site) : null;
        if (!existing) {
          await AccountMapping.create({
            site: site._id,
            key: mapping.key,
            label: mapping.label,
            group: mapping.group,
            isDebit: mapping.isDebit,
            account: account ? account._id : null,
          });
          console.log(`  Account mapping "${mapping.label}" -> ${account ? account.name : 'null'} (site: ${site.name})`);
        } else {
          let changed = false;
          if (existing.group !== mapping.group) {
            existing.group = mapping.group;
            changed = true;
          }
          if (fillEmptyAdvance && account) {
            existing.account = account._id;
            changed = true;
            logger.info('Default akun uang muka karyawan diisi', {
              siteId: String(site._id),
              accountNumber: mapping.accountNumber,
            });
          }
          if (changed) await existing.save();
        }
      }
    }

    console.log('End migration Account Mappings');
  } catch (e) {
    console.error('Error migrating account mappings:', e);
  }
};

module.exports = { migrate };
