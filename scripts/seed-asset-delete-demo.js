/* eslint-disable no-console */
/**
 * Dua aset contoh untuk mencoba tombol Hapus di AccountingSandbox:
 *   DEMO-DEL/001  pending (belum ada jurnal)
 *   DEMO-DEL/002  aktif, baru punya jurnal perolehan (dibatalkan dengan jurnal pembalik saat dihapus)
 * Menulis ke DB dari .env, aman dijalankan ulang: node scripts/seed-asset-delete-demo.js [siteId]
 */
require('dotenv').config();
const mongoose = require('mongoose');
const assetService = require('../src/modules/asset/asset.service');
const { Asset } = require('../src/modules/asset/asset.model');
const { Account } = require('../src/modules/account/account.model');
const { User } = require('../src/models/user.model');

const ASSETS = [
  {
    externalId: 'demo-del-001',
    code: 'DEMO-DEL/001',
    name: 'Kursi Kerja Ergonomis (salah input, belum aktif)',
    cost: 2500000,
    activate: false,
  },
  {
    externalId: 'demo-del-002',
    code: 'DEMO-DEL/002',
    name: 'Lemari Arsip Besi (salah input, sudah diaktifkan)',
    cost: 4800000,
    activate: true,
  },
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const siteId = process.argv[2] || String((await Asset.findOne({}).sort({ createdAt: 1 })).site);
  const byNumber = (accountNumber) => Account.findOne({ site: siteId, accountNumber }).setOptions({ autopopulate: false });
  const expense = await Account.findOne({ site: siteId, accountNumber: /^6-/, level: { $ne: 'header' } }).setOptions({
    autopopulate: false,
  });
  const [assetAcc, accumAcc, cash] = await Promise.all([byNumber('1-20004'), byNumber('1-20104'), byNumber('1-10001')]);
  const creator = await User.findOne({ email: 'test.admin.admin@proapps.id' });

  await assetService.syncAssets(
    siteId,
    ASSETS.map((a) => ({
      externalId: a.externalId,
      code: a.code,
      name: a.name,
      categoryCode: 'FUR',
      categoryName: 'Furnitur',
      acquisitionDate: '2026-11-03',
      acquisitionCost: a.cost,
    })),
    false
  );

  await Promise.all(
    ASSETS.filter((a) => a.activate).map(async (a) => {
      const asset = await Asset.findOne({ site: siteId, code: a.code, deleted: false });
      if (asset && asset.status === 'pending') {
        await assetService.activateAsset(
          siteId,
          asset._id,
          {
            assetAccount: assetAcc._id,
            creditAccount: cash._id,
            accumDeprAccount: accumAcc._id,
            deprExpenseAccount: expense._id,
            depreciationMethod: 'straight_line',
            usefulLifeYears: 4,
            residualValue: 0,
            accumulatedDepreciation: 0,
            depreciationStartDate: '2026-11-03',
          },
          String(creator._id)
        );
      }
    })
  );

  const rows = await Asset.find({ site: siteId, code: /^DEMO-DEL/ }).sort({ code: 1 });
  const statuses = await Promise.all(rows.map((a) => assetService.getDeletionStatus(a)));
  rows.forEach((a, i) =>
    console.log(`${a.code}  ${a.status}  boleh dihapus: ${statuses[i].allowed}  ${statuses[i].reason || ''}`)
  );
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
