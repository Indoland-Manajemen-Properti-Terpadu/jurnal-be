/* eslint-disable no-console, no-await-in-loop */
/**
 * Data demo Stok Opname, sama dengan prototipe (https://jurnalproapps.vercel.app/#gudang/tab/opname):
 *   SO/2026/06/0001  Gudang Utama, 30 Jun 2026, selesai (posted), semua selisih nol (tidak ada jurnal).
 *   SO/2026/11/0003  Gudang Lt. 2, 20 Nov 2026, sedang menghitung, Kertas A4 buku 10 rim belum dihitung (petugas Rudi Hermawan).
 * Jalankan setelah seed-stock-demo.js. Menulis ke DB dari .env, hanya untuk DB dev. Berhenti bila sudah ada.
 *   node scripts/seed-opname-demo.js [siteId]
 */
require('dotenv').config();
const mongoose = require('mongoose');
require('../src/modules/asset/asset.service');
const opnameService = require('../src/modules/stock/stockOpname.service');
const { StockOpname } = require('../src/modules/stock/stockOpname.model');
const { StockBalance } = require('../src/modules/stock/stockBalance.model');
const { Warehouse } = require('../src/modules/warehouse/warehouse.model');
const { Product } = require('../src/modules/product/product.model');
const { User } = require('../src/models/user.model');
const { Asset } = require('../src/modules/asset/asset.model');

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const site = process.argv[2] || String((await Asset.findOne({}).sort({ createdAt: 1 })).site);
  const admin = await User.findOne({ email: 'test.admin.admin@proapps.id' });
  const rudi = await User.findOne({ email: 'rudi.hermawan@demo.local' });
  const budi = await User.findOne({ email: 'budi.hartono@demo.local' });
  const [utama, lt2] = await Promise.all([
    Warehouse.findOne({ site, code: 'GDG-001' }),
    Warehouse.findOne({ site, code: 'GDG-002' }),
  ]);
  const kertas = await Product.findOne({ site, name: 'Kertas A4 80 gsm', deleted: false });
  const map = await Product.findOne({ site, name: 'Map plastik', deleted: false });
  if (!utama || !lt2 || !kertas || !map) throw new Error('Jalankan scripts/seed-stock-demo.js dulu');
  if (await StockOpname.exists({ site, number: { $in: ['SO/2026/06/0001', 'SO/2026/11/0003'] } })) {
    console.log('Data demo opname sudah ada.');
    process.exit(0);
  }

  // posted, nothing differed: written directly because a count dated in the past cannot go through the service (O2)
  const balances = await StockBalance.find({ site, warehouse: utama._id, product: { $in: [kertas._id, map._id] } });
  const qtyOf = (p) => (balances.find((b) => String(b.product) === String(p._id)) || { quantity: 0 }).quantity;
  const at = new Date('2026-06-30T10:00:00+07:00');
  await StockOpname.create({
    site,
    number: 'SO/2026/06/0001',
    warehouse: utama._id,
    date: at,
    scope: { type: 'all', categoryIds: [], productIds: [] },
    counterUser: (rudi || admin)._id,
    status: 'posted',
    startedAt: at,
    postedAt: at,
    createdBy: admin._id,
    lines: [kertas, map].map((p) => ({
      product: p._id,
      bookQty: qtyOf(p),
      countedQty: qtyOf(p),
      unitCost: 0,
      costFromBooks: true,
      countedBy: (rudi || admin)._id,
      countedAt: at,
    })),
    history: [
      { at, user: admin._id, action: 'Dokumen dibuat', note: '' },
      { at, user: admin._id, action: 'Mulai hitung', note: '' },
      { at, user: (rudi || admin)._id, action: 'Dikirim untuk persetujuan', note: '' },
      { at, user: admin._id, action: 'Disetujui dan diposting', note: 'Tidak ada selisih' },
    ],
  });

  // counting, through the service: the warehouse is frozen and the books are taken as they are
  const draft = await opnameService.createOpname(
    {
      warehouse: String(lt2._id),
      date: new Date('2026-11-20T09:00:00+07:00'),
      scope: { type: 'manual', productIds: [String(kertas._id)] },
      counterUser: String((rudi || budi || admin)._id),
    },
    site,
    String(admin._id)
  );
  await opnameService.startOpname(draft.id, site, String(admin._id));
  await StockOpname.updateOne({ _id: draft._id }, { $set: { number: 'SO/2026/11/0003' } });
  console.log('Selesai: SO/2026/06/0001 (posted) dan SO/2026/11/0003 (counting, Gudang Lt. 2)');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
