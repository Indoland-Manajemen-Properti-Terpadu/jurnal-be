/* eslint-disable no-console */
/**
 * Isi data contoh (vendor, lokasi, foto, dst.) pada aset SW-2026-001 lewat service asli, jadi ikut terkirim ke proapps.
 * Menulis ke DB dari .env, jalankan manual: node scripts/fill-asset-sample.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const assetService = require('../src/modules/asset/asset.service');
const { Asset } = require('../src/modules/asset/asset.model');

const CODE = process.argv[2] || 'SW-2026-001';

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const asset = await Asset.findOne({ code: CODE });
  if (!asset) throw new Error(`Aset ${CODE} tidak ditemukan`);
  const saved = await assetService.updateAsset(String(asset.site), String(asset._id), {
    brand: 'Solusi Akuntansi Nusantara',
    modelType: 'Akuntansi Enterprise (3 tahun, 10 user)',
    serialNumber: 'SAN-ENT-2026-0201',
    warrantyUntil: new Date('2029-02-01'),
    condition: 'new',
    location: 'Cloud (server vendor) - dikelola tim IT, Tower A Lantai 3',
    vendor: {
      name: 'PT Solusi Akuntansi Nusantara',
      phone: '021-5558811',
      email: 'sales@sanusantara.example.id',
      address: 'Jl. Gatot Subroto Kav. 21, Jakarta Selatan 12930',
    },
    photos: [
      'https://placehold.co/800x600/png?text=Lisensi+Akuntansi+Sertifikat',
      'https://placehold.co/800x600/png?text=Lisensi+Akuntansi+Invoice',
    ],
  });
  const { code, vendor, location, photos, proappsSyncedAt, proappsSyncError } = saved.toJSON();
  console.log(JSON.stringify({ code, vendor, location, photos, proappsSyncedAt, proappsSyncError }, null, 2));
  process.exit(0);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
