/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Bukukan penyusutan bulanan aset aktif yang belum dibukukan (jurnal per bulan, nilai buku ikut turun).
 * Aset yang sudah lama aktif (mis. sejak 2024) tertinggal banyak bulan; penjadwal bulanan sengaja tidak
 * membukukan yang tertinggal lebih dari 1 bulan, jadi dikejar lewat skrip ini.
 *
 *   node scripts/post-asset-depreciation.js                      # dry-run semua site: tampilkan rencananya
 *   node scripts/post-asset-depreciation.js --apply              # bukukan
 *   node scripts/post-asset-depreciation.js --site=<id> --up-to=2026-10 --apply
 *
 * Bulan yang periodenya sudah dikunci tidak bisa dibukukan; asetnya dilaporkan gagal dan sisanya tetap jalan.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const assetService = require('../src/modules/asset/asset.service');
const { Asset } = require('../src/modules/asset/asset.model');

const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1];
const apply = process.argv.includes('--apply');

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const sites = arg('site')
    ? [arg('site')]
    : (await Asset.distinct('site', { status: 'active', deleted: false })).map(String);

  for (const site of sites) {
    const result = await assetService.postDepreciation(site, { upTo: arg('up-to'), dryRun: !apply }, null);
    console.log(`\nSite ${site}  s/d ${result.upTo}`);
    result.plan.forEach((p) => console.log(`  ${p.code}  ${p.months} bulan (${p.from} s/d ${p.to})  Rp ${p.amount}`));
    result.failed.forEach((f) => console.log(`  GAGAL ${f.code} mulai ${f.from || '-'}: ${f.message}`));
    console.log(
      `  ${apply ? 'Dibukukan' : 'Akan dibukukan (dry-run)'}: ${result.months} bulan, ${result.assets} aset, Rp ${
        result.amount
      }`
    );
  }
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
