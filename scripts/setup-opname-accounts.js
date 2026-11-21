/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, no-continue */
/**
 * Prasyarat Stok Opname (PRO-106) untuk site yang sudah ada:
 *   1. akun 6-60006 Beban Kerusakan Persediaan (sub dari 6-10000) dan 8-10006 Beban Kehilangan Persediaan (sub dari 8-10000);
 *   2. pemetaan akun selisih per alasan (opname_rusak, opname_kedaluwarsa, opname_hilang, opname_salah_catat,
 *      opname_ditemukan, opname_lainnya) yang belum ada atau belum berakun diisi dengan akun bawaannya. Pemetaan yang
 *      sudah berakun tidak diubah.
 * Dry-run secara default.
 *
 *   node scripts/setup-opname-accounts.js [siteId] [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');
require('../src/models');
const { Account } = require('../src/modules/account/account.model');
const { CategoryAccount } = require('../src/modules/categoryAccount/categoryAccount.model');
const { AccountMapping } = require('../src/modules/setting/setting.model');
const { Site } = require('../src/models/site.model');
const { REASON, REASON_LABEL, DEFAULT_REASON_ACCOUNT, mappingKeyOf } = require('../src/modules/stock/opname.rules');

const ACCOUNTS = [
  { number: '6-60006', name: 'Beban Kerusakan Persediaan', head: '6-10000', category: 'BOP', desc: 'Beban' },
  { number: '8-10006', name: 'Beban Kehilangan Persediaan', head: '8-10000', category: 'BLN', desc: 'Beban Lain-lain' },
];

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const only = args.find((a) => !a.startsWith('--'));
  await mongoose.connect(process.env.MONGODB_URL);
  console.log(apply ? 'MODE: apply' : 'MODE: dry-run (tambahkan --apply untuk menulis)');
  const sites = await Site.find(only ? { _id: only } : {})
    .select('name')
    .lean();
  for (const site of sites) {
    const label = `${site.name} (${site._id})`;
    for (const def of ACCOUNTS) {
      const exists = await Account.exists({ site: site._id, accountNumber: def.number });
      if (exists) {
        console.log(`${label}: akun ${def.number} sudah ada`);
        continue;
      }
      const head = await Account.findOne({ site: site._id, accountNumber: def.head }).setOptions({ autopopulate: false });
      const category = await CategoryAccount.findOne({ categoryID: def.category });
      if (!head || !category) {
        console.log(`${label}: lewati ${def.number}, akun induk ${def.head} tidak ada`);
        continue;
      }
      const sample = await Account.findOne({ site: site._id, headAccount: head._id })
        .setOptions({ autopopulate: false })
        .select('desc')
        .lean();
      console.log(`${label}: buat akun ${def.number} ${def.name}`);
      if (apply) {
        const account = await Account.create({
          site: site._id,
          accountNumber: def.number,
          name: def.name,
          desc: (sample && sample.desc) || def.desc,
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
    // a mapping row that exists without an account (the app creates the rows when it starts) gets the default account
    for (const reason of Object.values(REASON)) {
      const key = mappingKeyOf(reason);
      const mapping = await AccountMapping.findOne({ site: site._id, key }).setOptions({ autopopulate: false });
      const target = await Account.findOne({ site: site._id, accountNumber: DEFAULT_REASON_ACCOUNT[reason] }).setOptions({
        autopopulate: false,
      });
      if (mapping && mapping.account) continue;
      if (!target && !apply) {
        console.log(`${label}: ${key} diisi ${DEFAULT_REASON_ACCOUNT[reason]} setelah akunnya dibuat`);
        continue;
      }
      console.log(`${label}: ${key} -> ${DEFAULT_REASON_ACCOUNT[reason]}`);
      if (apply && target) {
        if (mapping) await AccountMapping.updateOne({ _id: mapping._id }, { $set: { account: target._id } });
        else {
          await AccountMapping.create({
            site: site._id,
            key,
            label: `Selisih opname: ${REASON_LABEL[reason]}`,
            group: 'inventory',
            isDebit: reason !== 'ditemukan',
            account: target._id,
          });
        }
      }
    }
  }
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
