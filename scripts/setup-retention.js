/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, no-continue */
/**
 * Prasyarat retensi pembelian untuk site yang sudah ada:
 *   1. akun 2-10151 Hutang Retensi (kewajiban lancar, sub dari 2-10000);
 *   2. pemetaan "purchase_retention_payable" menunjuk ke akun itu bila belum ada akunnya.
 * Dry-run secara default.
 *
 *   node scripts/setup-retention.js [siteId] [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');
require('../src/models');
const { Account } = require('../src/modules/account/account.model');
const { CategoryAccount } = require('../src/modules/categoryAccount/categoryAccount.model');
const { AccountMapping } = require('../src/modules/setting/setting.model');
const { Site } = require('../src/models/site.model');

const NUMBER = '2-10151';
const HEAD = '2-10000';
const NAME = 'Hutang Retensi';
const MAPPING_KEY = 'purchase_retention_payable';

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const only = args.find((a) => !a.startsWith('--'));
  await mongoose.connect(process.env.MONGODB_URL);
  console.log(apply ? 'MODE: apply' : 'MODE: dry-run (tambahkan --apply untuk menulis)');

  const sites = await Site.find(only ? { _id: only } : {})
    .select('name')
    .lean();
  const category = await CategoryAccount.findOne({ categoryID: 'KLL' });
  for (const site of sites) {
    const label = `${site.name} (${site._id})`;
    const head = await Account.findOne({ site: site._id, accountNumber: HEAD }).setOptions({ autopopulate: false });
    let account = await Account.findOne({ site: site._id, accountNumber: NUMBER }).setOptions({ autopopulate: false });
    if (!account) {
      if (!head) {
        console.log(`${label}: lewati, akun induk ${HEAD} tidak ada`);
        continue;
      }
      console.log(`${label}: buat akun ${NUMBER} ${NAME}`);
      if (apply) {
        account = await Account.create({
          site: site._id,
          accountNumber: NUMBER,
          name: NAME,
          desc: 'Kewajiban Lancar Lainnya',
          category: category._id,
          headAccount: head._id,
          level: 'sub',
          isLocked: true,
          isAllUser: true,
          debit: 0,
          credit: 0,
        });
        await Account.updateOne({ _id: head._id }, { $addToSet: { subAccount: account._id } });
      }
    }

    const mapping = await AccountMapping.findOne({ site: site._id, key: MAPPING_KEY }).setOptions({ autopopulate: false });
    if (!mapping) {
      console.log(
        `${label}: pemetaan ${MAPPING_KEY} belum ada, dibuat saat seed pemetaan akun (jalankan ulang skrip ini sesudahnya)`
      );
    } else if (mapping.account) {
      console.log(`${label}: pemetaan sudah diatur`);
    } else {
      console.log(`${label}: arahkan pemetaan ke ${NUMBER}`);
      if (apply && account) await AccountMapping.updateOne({ _id: mapping._id }, { $set: { account: account._id } });
    }
  }
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
