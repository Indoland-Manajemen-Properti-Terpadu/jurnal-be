/* eslint-disable no-console */
/**
 * Kirim postman/asset-sync-vendor-baru.sample.json lewat service sync asli, supaya vendor barunya jadi kontak
 * Supplier yang "perlu dilengkapi". Menulis ke DB dari .env, jalankan manual:
 *   node scripts/seed-vendor-review-sample.js [siteId]
 * Tanpa siteId dipakai site dari aset yang sudah ada.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const assetService = require('../src/modules/asset/asset.service');
const { Asset } = require('../src/modules/asset/asset.model');
const { Contact } = require('../src/modules/contact/contact.model');
const sample = require('../postman/asset-sync-vendor-baru.sample.json');

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const siteId = process.argv[2] || String((await Asset.findOne({}).sort({ createdAt: 1 })).site);
  const result = await assetService.syncAssets(siteId, sample.assets, false);
  const assets = await Asset.find({ site: siteId, externalId: { $in: sample.assets.map((a) => a.externalId) } })
    .setOptions({ autopopulate: false })
    .lean();
  const contacts = await Contact.find({ _id: { $in: assets.map((a) => a.vendorContact).filter(Boolean) } })
    .setOptions({ autopopulate: false })
    .lean();
  console.log(JSON.stringify({ siteId, result }, null, 2));
  console.log(
    assets.map((a) => `${a.externalId} -> ${a.vendorContact || 'tanpa kontak'} (${a.vendor && a.vendor.name})`).join('\n')
  );
  console.log(
    contacts
      .map((c) => `${c.contactNumber} ${c.displayName} needsReview=${c.needsReview} createdFrom=${c.createdFrom}`)
      .join('\n')
  );
  process.exit(0);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
