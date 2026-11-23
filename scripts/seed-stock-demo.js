/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
/**
 * Data demo Gudang dan Mutasi Stok, sama dengan prototipe (https://jurnalproapps.vercel.app/#gudang):
 *   4 gudang (GDG-001 utama, GDG-002, GDG-003, GDG-004 Gudang Lama nonaktif), 7 produk persediaan,
 *   3 penerimaan barang (lewat service sungguhan: stok + jurnal Dr Persediaan / Cr Hutang) dan 2 pindah barang.
 *   Nilai persediaan Rp 11.935.000 = saldo akun 1-10300 Persediaan.
 * Menulis ke DB dari .env dan hanya untuk DB dev. Berhenti bila data demo sudah ada.
 *   node scripts/seed-stock-demo.js [siteId]
 */
require('dotenv').config();
const mongoose = require('mongoose');
require('../src/modules/asset/asset.service');
const warehouseService = require('../src/modules/warehouse/warehouse.service');
const transferService = require('../src/modules/stock/stockTransfer.service');
const { createGoodsReceipt } = require('../src/modules/goodsReceipt/goodsReceipt.service');
const { Asset } = require('../src/modules/asset/asset.model');
const { Account } = require('../src/modules/account/account.model');
const { Contact } = require('../src/modules/contact/contact.model');
const { Unit } = require('../src/modules/unit/unit.model');
const { Product } = require('../src/modules/product/product.model');
const { User } = require('../src/models/user.model');
const { Warehouse } = require('../src/modules/warehouse/warehouse.model');
const { StockBalance } = require('../src/modules/stock/stockBalance.model');
const { StockMovement } = require('../src/modules/stock/stockMovement.model');
const { StockTransfer } = require('../src/modules/stock/stockTransfer.model');
const { GoodsReceipt } = require('../src/modules/goodsReceipt/goodsReceipt.model');
const { PurchaseOrder } = require('../src/modules/purchaseOrder/purchaseOrder.model');
const { PurchaseRequest } = require('../src/modules/purchaseRequest/purchaseRequest.model');
const { AccountMapping } = require('../src/modules/setting/setting.model');

const PRODUCTS = [
  { key: 'kertas', name: 'Kertas A4 80 gsm', unit: 'rim', price: 56000 },
  { key: 'map', name: 'Map plastik', unit: 'pcs', price: 3500 },
  { key: 'tinta', name: 'Tinta printer', unit: 'box', price: 185000 },
  { key: 'pipa', name: 'Pipa PVC', unit: 'pcs', price: 65000 },
  { key: 'elbow', name: 'Elbow PVC', unit: 'pcs', price: 6500 },
  { key: 'cairan', name: 'Cairan pembersih lantai', unit: 'box', price: 85000 },
  { key: 'pel', name: 'Kain pel microfiber', unit: 'pcs', price: 22500 },
];

const WAREHOUSES = [
  { code: 'GDG-001', name: 'Gudang Utama', city: 'Jakarta', pic: 'Rudi Hermawan', isDefault: true },
  {
    code: 'GDG-002',
    name: 'Gudang Lt. 2',
    city: 'Jakarta',
    postalCode: '12190',
    address: 'Jl. Jenderal Sudirman Kav. 52-53, Lantai 2 Ruang Service',
    phone: '021-5150124',
    notes: 'Gudang penyangga untuk kebutuhan harian lantai 1-5.',
    pic: 'Budi Hartono',
  },
  { code: 'GDG-003', name: 'Gudang Lt. 3', city: 'Jakarta' },
  { code: 'GDG-004', name: 'Gudang Lama', city: 'Jakarta' },
];

const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, '.');

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  const siteId = process.argv[2] || String((await Asset.findOne({}).sort({ createdAt: 1 })).site);
  const admin = await User.findOne({ email: 'test.admin.admin@proapps.id' });
  const actor = String(admin._id);

  if (await Product.exists({ site: siteId, name: 'Kertas A4 80 gsm', deleted: false })) {
    console.log('Data demo sudah ada.');
    process.exit(0);
  }

  // earlier test data of the stock module (one throwaway product and what it moved) is removed so the totals are the demo's
  const test = await Product.findOne({ site: siteId, name: 'Kertas A4 uji stok' }).setOptions({ autopopulate: false });
  if (test) {
    await Promise.all([
      StockMovement.deleteMany({ site: siteId, product: test._id }),
      StockBalance.deleteMany({ site: siteId, product: test._id }),
      StockTransfer.deleteMany({ site: siteId, 'items.product': test._id }),
    ]);
    await Product.deleteOne({ _id: test._id });
    console.log('Data uji stok sebelumnya dibersihkan');
  }

  // accounts the receipt posts to: Persediaan and the payable of goods not yet billed. The mapping of the site wins;
  // only an empty mapping is filled, from the usual account numbers, so a site with its own chart is left as it is.
  const accountOfMapping = async (key, fallbackNumber) => {
    const mapping = await AccountMapping.findOne({ site: siteId, key }).setOptions({ autopopulate: false });
    if (mapping && mapping.account) return mapping.account;
    const account = await Account.findOne({ site: siteId, accountNumber: fallbackNumber }).setOptions({
      autopopulate: false,
    });
    if (!account)
      throw new Error(
        `Pemetaan akun "${key}" kosong dan akun ${fallbackNumber} tidak ada. Atur pemetaannya di Settings > Account Mappings dulu.`
      );
    await AccountMapping.updateOne({ site: siteId, key }, { $set: { account: account._id } });
    return account._id;
  };
  const inventory = { _id: await accountOfMapping('inventory', '1-10300') };
  await accountOfMapping('purchase_unbilled_payable', '2-10200');

  // people in charge
  const users = {};
  await Promise.all(
    ['Rudi Hermawan', 'Budi Hartono'].map(async (name) => {
      const email = `${slug(name)}@demo.local`;
      users[name] =
        (await User.findOne({ email })) ||
        (await User.create({ name, email, password: `Demo-${Math.random().toString(36).slice(2)}A1`, site: siteId }));
    })
  );

  // warehouses, in order so the codes come out GDG-001..004; an existing one with the code is brought to the demo data
  const warehouses = {};
  // eslint-disable-next-line no-restricted-syntax
  for (const w of WAREHOUSES) {
    const data = {
      name: w.name,
      city: w.city,
      postalCode: w.postalCode,
      address: w.address,
      phone: w.phone,
      notes: w.notes,
      picUserId: w.pic ? String(users[w.pic]._id) : undefined,
    };
    // eslint-disable-next-line no-await-in-loop
    const existing = await Warehouse.findOne({ site: siteId, code: w.code });
    // eslint-disable-next-line no-await-in-loop
    warehouses[w.code] = existing
      ? await warehouseService.updateWarehouse(String(existing._id), data, siteId, actor)
      : await warehouseService.createWarehouse({ code: w.code, ...data, isDefault: !!w.isDefault }, siteId, actor);
  }

  // units and products (stocked, with the inventory account)
  const units = {};
  await Promise.all(
    [...new Set(PRODUCTS.map((p) => p.unit))].map(async (name) => {
      units[name] = (await Unit.findOne({ site: siteId, name })) || (await Unit.create({ site: siteId, name }));
    })
  );
  const products = {};
  await Promise.all(
    PRODUCTS.map(async (p) => {
      products[p.key] = await Product.create({
        site: siteId,
        name: p.name,
        unit: units[p.unit]._id,
        buyingInfo: { isPurchased: true, unitPrice: p.price },
        inventoryInfo: { isTracked: true, inventoryAccount: inventory._id, minStock: 0 },
      });
    })
  );

  // goods receipts through the real service: an approved PO per receipt, then the receipt moves stock and posts the journal
  const vendor = await Contact.findOne({ site: siteId, contactType: 'Supplier' });
  let seq = 0;
  const line = (key, qty) => {
    const p = PRODUCTS.find((x) => x.key === key);
    return { key, qty, name: p.name, unit: p.unit, price: p.price };
  };
  const receive = async ({ date, warehouse, lines, number }) => {
    seq += 1;
    const total = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
    const pr = await PurchaseRequest.create({
      site: siteId,
      transactionNumber: `DEMO-PR/${seq}`,
      transactionDate: date,
      items: lines.map((l) => ({
        product: products[l.key]._id,
        description: l.name,
        quantity: l.qty,
        unit: units[l.unit]._id,
      })),
      createdBy: actor,
    });
    const po = await PurchaseOrder.create({
      site: siteId,
      transactionNumber: `DEMO-PO/${seq}`,
      transactionDate: date,
      vendor: vendor._id,
      purchaseRequest: pr._id,
      status: 'SENT',
      items: lines.map((l, i) => ({
        requestItem: pr.items[i]._id,
        product: products[l.key]._id,
        description: l.name,
        quantity: l.qty,
        unit: units[l.unit]._id,
        unitPrice: l.price,
        amount: l.qty * l.price,
      })),
      subtotal: total,
      total,
      finalAmount: total,
      createdBy: actor,
    });
    const receipt = await createGoodsReceipt(
      {
        purchaseOrder: String(po._id),
        transactionDate: date,
        warehouse: String(warehouse._id),
        items: po.items.map((item) => ({ purchaseOrderItem: String(item._id), receivedQty: item.quantity })),
      },
      siteId,
      actor
    );
    // the document numbers of the reference
    await GoodsReceipt.updateOne({ _id: receipt._id }, { $set: { transactionNumber: number } });
  };

  await receive({
    date: new Date('2026-10-01'),
    warehouse: warehouses['GDG-004'],
    lines: [line('kertas', 60)],
    number: 'FPB/2026/10/0001',
  });
  await receive({
    date: new Date('2026-10-01'),
    warehouse: warehouses['GDG-001'],
    lines: [line('map', 200), line('pipa', 64), line('elbow', 25), line('cairan', 14), line('pel', 31)],
    number: 'FPB/2026/10/0002',
  });
  await receive({
    date: new Date('2026-11-03'),
    warehouse: warehouses['GDG-001'],
    lines: [line('tinta', 9)],
    number: 'FPB/2026/11/0002',
  });

  const approver = await User.findOne({ site: siteId, role: 'superadmin' });
  if (!approver) throw new Error('Butuh satu user super admin untuk menyetujui pindah barang demo');
  // transfers: Gudang Lama -> Gudang Utama (2 Oct), Gudang Utama -> Gudang Lt. 2 (2 Nov)
  const move = async (date, from, to, key, qty, number) => {
    const doc = await transferService.createTransfer(
      {
        transactionDate: date,
        fromWarehouse: String(warehouses[from]._id),
        toWarehouse: String(warehouses[to]._id),
        items: [{ product: String(products[key]._id), quantity: qty }],
      },
      siteId,
      actor
    );
    // a transfer waits for approval: a super admin (not the maker) approves it and the stock moves on its date
    await transferService.approveTransfer(doc.id, '', siteId, approver, { date });
    await StockTransfer.updateOne({ _id: doc._id }, { $set: { transactionNumber: number } });
  };
  await move(new Date('2026-10-02'), 'GDG-004', 'GDG-001', 'kertas', 60, 'PDH/2026/10/0003');
  await move(new Date('2026-11-02'), 'GDG-001', 'GDG-002', 'kertas', 10, 'PDH/2026/11/0001');

  // Gudang Lama is empty now: switch it off (3 of 4 warehouses stay active)
  await warehouseService.setWarehouseStatus(String(warehouses['GDG-004']._id), 'inactive', siteId, actor);

  // minimum stock of Gudang Utama: Tinta printer (9) and Cairan pembersih lantai (14) are below it, Kertas A4 (50) is not
  await warehouseService.setMinStock(
    String(warehouses['GDG-001']._id),
    [
      { productId: String(products.tinta._id), minQty: 10 },
      { productId: String(products.cairan._id), minQty: 20 },
      { productId: String(products.kertas._id), minQty: 20 },
    ],
    siteId,
    actor
  );
  console.log('Data demo stok dibuat untuk site', siteId);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
