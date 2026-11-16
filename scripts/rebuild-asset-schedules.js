/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Jadwal penyusutan dihitung mulai dari BULAN tanggal mulai disusutkan (dulu bulan setelahnya), jadi jadwal yang
 * sudah tersimpan di aset aktif perlu dihitung ulang. Hanya `schedule` yang berubah: tidak ada jurnal yang disentuh.
 * Jurnal penyusutan/pelepasan yang sudah dibukukan dengan aturan lama harus dikoreksi lewat void + posting ulang.
 *
 *   node scripts/rebuild-asset-schedules.js            # dry-run: tampilkan aset yang berubah
 *   node scripts/rebuild-asset-schedules.js --apply    # tulis
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { Asset } = require('../src/modules/asset/asset.model');
const { calendarSchedule } = require('../src/modules/asset/asset.calculator');

const apply = process.argv.includes('--apply');

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const assets = await Asset.collection
    .find({ usefulLifeYears: { $gt: 0 }, status: { $in: ['active', 'fully_depreciated'] } })
    .toArray();

  let changed = 0;
  for (const asset of assets) {
    const schedule = calendarSchedule(
      asset.depreciationMethod,
      asset.acquisitionCost,
      asset.residualValue,
      asset.usefulLifeYears,
      asset.depreciationStartDate || asset.acquisitionDate
    );
    if (JSON.stringify(schedule) !== JSON.stringify(asset.schedule)) {
      changed += 1;
      const was = (asset.schedule || []).map((row) => `${row.year}:${row.months}`).join(' ');
      console.log(`${asset.code}  ${was}  ->  ${schedule.map((row) => `${row.year}:${row.months}`).join(' ')}`);
      if (apply) await Asset.collection.updateOne({ _id: asset._id }, { $set: { schedule } });
    }
  }
  console.log(`${apply ? 'Diperbarui' : 'Akan diperbarui (dry-run)'}: ${changed} dari ${assets.length} aset`);
  process.exit(0);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
