/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, no-continue */
/**
 * Prasyarat harga perolehan persediaan (revisi PRO-102) untuk site yang sudah ada:
 *   1. akun 2-10150 Barang Diterima Belum Ditagih (kewajiban lancar, sub dari 2-10000);
 *   2. pemetaan "purchase_unbilled_payable" menunjuk ke akun itu, menggantikan akun lama.
 * Pemetaan hanya diganti bila belum ada akunnya, atau site belum punya penerimaan barang yang sudah dibukukan: jurnal
 * lama tetap di akun lama, dan faktur berikutnya akan membersihkan akun yang baru. Dengan --force pemetaan diganti
 * juga bila sudah ada penerimaan (pakai hanya bila akun lama memang akan dibereskan sendiri).
 * Dry-run secara default.
 *
 *   node scripts/setup-landed-cost.js [siteId] [--apply] [--force]
 */
require('dotenv').config();
const mongoose = require('mongoose');
require('../src/models');
const { Account } = require('../src/modules/account/account.model');
const { CategoryAccount } = require('../src/modules/categoryAccount/categoryAccount.model');
const { AccountMapping } = require('../src/modules/setting/setting.model');
const { JournalTransaction } = require('../src/modules/journal/journal.model');
const { Site } = require('../src/models/site.model');
const { JOURNAL_SOURCE } = require('../src/modules/purchase/purchase.constant');

const NUMBER = '2-10150';
const HEAD = '2-10000';
const MAPPING_KEY = 'purchase_unbilled_payable';

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const force = args.includes('--force');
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
      console.log(`${label}: buat akun ${NUMBER} Barang Diterima Belum Ditagih`);
      if (apply) {
        account = await Account.create({
          site: site._id,
          accountNumber: NUMBER,
          name: 'Barang Diterima Belum Ditagih',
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
      console.log(`${label}: pemetaan ${MAPPING_KEY} belum ada, dibuat saat seed pemetaan akun`);
    } else if (account && String(mapping.account) === String(account._id)) {
      console.log(`${label}: pemetaan sudah ke ${NUMBER}`);
    } else {
      const posted = await JournalTransaction.countDocuments({
        site: site._id,
        sourceType: JOURNAL_SOURCE.RECEIPT,
        status: { $ne: 'VOID' },
      });
      if (mapping.account && posted > 0 && !force) {
        console.log(
          `${label}: pemetaan tidak diganti, sudah ada ${posted} jurnal penerimaan di akun lama (pakai --force untuk memaksa)`
        );
      } else {
        console.log(`${label}: arahkan pemetaan ke ${NUMBER}`);
        if (apply && account)
          await AccountMapping.updateOne(
            { _id: mapping._id },
            { $set: { account: account._id, label: 'Barang Diterima Belum Ditagih' } }
          );
      }
    }
  }
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
