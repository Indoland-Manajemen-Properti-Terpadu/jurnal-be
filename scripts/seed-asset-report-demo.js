/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop, no-continue */
/**
 * Demo berita acara aset (rusak berat / hilang) lewat service asli, supaya alur persetujuannya bisa dicoba di UI:
 *   DEMO-BA/001  hilang, sudah disetujui (aset dilepas, jurnal penghapusan dibukukan)
 *   DEMO-BA/002  rusak berat dengan klaim, menunggu persetujuan
 *   DEMO-BA/003  rusak berat, ditolak
 * Menulis ke DB dari .env, aman dijalankan ulang: node scripts/seed-asset-report-demo.js [siteId]
 */
require('dotenv').config();
const mongoose = require('mongoose');
const assetService = require('../src/modules/asset/asset.service');
const reportService = require('../src/modules/assetReport/assetReport.service');
const { Asset } = require('../src/modules/asset/asset.model');
const { AssetReport } = require('../src/modules/assetReport/assetReport.model');
const { Account } = require('../src/modules/account/account.model');
const { User } = require('../src/models/user.model');
const { sampleSignature, samplePhoto } = require('./sample-signature');

const ASSETS = [
  { externalId: 'demo-ba-001', code: 'DEMO-BA/001', name: 'Laptop Lenovo ThinkPad (demo berita acara)', cost: 12000000 },
  { externalId: 'demo-ba-002', code: 'DEMO-BA/002', name: 'Printer Epson L5290 (demo berita acara)', cost: 8000000 },
  { externalId: 'demo-ba-003', code: 'DEMO-BA/003', name: 'Proyektor BenQ (demo berita acara)', cost: 6000000 },
];

const REPORTS = [
  {
    code: 'DEMO-BA/001',
    type: 'lost',
    incidentDate: '2026-10-20',
    description: 'Laptop hilang dari ruang Finance lantai 3 saat jam istirahat. Sudah dicek CCTV dan dilaporkan ke satpam.',
    decision: 'approve',
  },
  {
    code: 'DEMO-BA/002',
    type: 'damaged',
    incidentDate: '2026-11-05',
    description: 'Printer terkena korsleting listrik dan kepala cetak terbakar. Biaya perbaikan melebihi nilai bukunya.',
    proceedsAmount: 2000000,
    decision: 'pending',
  },
  {
    code: 'DEMO-BA/003',
    type: 'damaged',
    incidentDate: '2026-11-10',
    description: 'Lampu proyektor mati. Masih bisa diganti lampunya.',
    decision: 'reject',
  },
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const siteId = process.argv[2] || String((await Asset.findOne({}).sort({ createdAt: 1 })).site);
  const byNumber = async (accountNumber) =>
    Account.findOne({ site: siteId, accountNumber }).setOptions({ autopopulate: false });
  const expense = await Account.findOne({ site: siteId, accountNumber: /^6-/, level: { $ne: 'header' } }).setOptions({
    autopopulate: false,
  });
  const [assetAcc, accumAcc, cash] = await Promise.all([byNumber('1-20004'), byNumber('1-20104'), byNumber('1-10001')]);
  const creator = await User.findOne({ email: 'test.admin.admin@proapps.id' }).populate('accessRole');
  const approver = await User.findOne({ email: 'test.superadmin@proapps.id' }).populate('accessRole');

  await assetService.syncAssets(
    siteId,
    ASSETS.map((a) => ({
      externalId: a.externalId,
      code: a.code,
      name: a.name,
      categoryCode: 'IT',
      categoryName: 'Perangkat IT',
      acquisitionDate: '2026-02-01',
      acquisitionCost: a.cost,
    })),
    false
  );

  for (const a of ASSETS) {
    const asset = await Asset.findOne({ site: siteId, code: a.code, deleted: false });
    if (asset.status === 'pending') {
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
          depreciationStartDate: '2026-02-01',
        },
        String(creator._id)
      );
    }
  }

  for (const r of REPORTS) {
    const asset = await Asset.findOne({ site: siteId, code: r.code, deleted: false });
    if (await AssetReport.exists({ site: siteId, asset: asset._id })) continue;
    const created = await reportService.createAssetReport(
      {
        assetId: String(asset._id),
        type: r.type,
        incidentDate: new Date(r.incidentDate),
        description: r.description,
        proceedsAmount: r.proceedsAmount || 0,
        proceedsAccount: r.proceedsAmount ? String(cash._id) : null,
        gainLossAccount: null,
      },
      siteId,
      String(creator._id),
      // evidence is needed for every type except a lost asset
      r.type === 'lost' ? [] : [samplePhoto('foto-bukti')],
      sampleSignature('ttd-pengaju')
    );
    if (r.decision === 'approve') {
      // the creator holds no approving role, so this is refused
      await reportService
        .approveAssetReport(created.id, siteId, creator, 'coba sendiri', sampleSignature('ttd-pembuat'))
        .catch((e) => console.log(`  ditolak: ${e.message}`));
      await reportService.approveAssetReport(
        created.id,
        siteId,
        approver,
        'Sesuai laporan satpam dan CCTV',
        sampleSignature('ttd-penyetuju', [10, 10, 10])
      );
    }
    if (r.decision === 'reject') {
      await reportService.rejectAssetReport(
        created.id,
        siteId,
        approver,
        'Cukup ganti lampu, tidak perlu dihapus dari aset.'
      );
    }
  }

  const rows = await AssetReport.find({ site: siteId, 'snapshot.code': /^DEMO-BA/ })
    .sort({ number: 1 })
    .lean();
  rows.forEach((r) =>
    console.log(
      `${r.number}  ${r.snapshot.code}  ${r.type}  ${r.status}  nilai buku ${r.snapshot.bookValue}  perkiraan ${
        r.snapshot.estimatedGainLoss
      }  hasil ${JSON.stringify(r.result || null)}`
    )
  );
  const assets = await Asset.find({ site: siteId, code: /^DEMO-BA/ })
    .sort({ code: 1 })
    .lean();
  assets.forEach((a) => console.log(`${a.code}  ${a.status}  ${a.disposalType}  rugi/laba ${a.disposalGainLoss}`));
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
