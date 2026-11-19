/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Data uji alur Penjualan lewat service asli, supaya semua status bisa dicoba di UI:
 *   Penawaran  : draf, menunggu jawaban, diterima (jadi pesanan), ditolak, kedaluwarsa
 *   Pesanan    : dari penawaran (dikonfirmasi lalu difakturkan), draf
 *   Faktur     : belum dibayar, dibayar sebagian, lunas, draf, dari pesanan, satu lagi belum dibayar
 *   Retur      : draf, terbit (potong tagihan), terbit (jadi kredit), selesai (kredit dipakai ke faktur lain), dibatalkan
 * Semua dokumen memakai customerRefNumber "DEMO-SALES-..." (retur ikut fakturnya). Yang dipakai: pelanggan dan produk
 * jual yang sudah ada di site (kurang dari 4 pelanggan dilengkapi kontak "Pelanggan Demo n"), dan pemetaan akun piutang,
 * pendapatan, serta kelebihan pembayaran pelanggan.
 * Menulis ke DB dari .env. Aman dijalankan ulang: berhenti bila data demo sudah ada.
 *   node scripts/seed-sales-demo.js [siteId]
 */
require('dotenv').config();

// only demo data is written: the startup migrations that importing the services would run are not needed
process.env.SKIP_MIGRATION_ON_IMPORT = process.env.SKIP_MIGRATION_ON_IMPORT || '1';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Contact } = require('../src/modules/contact/contact.model');
const { Product } = require('../src/modules/product/product.model');
const { Account } = require('../src/modules/account/account.model');
const { Sale } = require('../src/modules/sale/sale.model');
const { SaleQuote } = require('../src/modules/saleQuote/saleQuote.model');
const { User } = require('../src/models/user.model');
const settingService = require('../src/modules/setting/setting.service');
const saleService = require('../src/modules/sale/sale.service');
const quoteService = require('../src/modules/saleQuote/saleQuote.service');
const orderService = require('../src/modules/saleOrder/saleOrder.service');
const paymentService = require('../src/modules/salePayment/salePayment.service');
const returnService = require('../src/modules/saleReturn/saleReturn.service');

// every model is registered so that references (contact groups, tags, ...) can be resolved when documents are made
const MODULES = path.join(__dirname, '../src/modules');
fs.readdirSync(MODULES).forEach((dir) => {
  const full = path.join(MODULES, dir);
  if (!fs.statSync(full).isDirectory()) return;
  fs.readdirSync(full)
    .filter((file) => /model\.js$/.test(file))
    // eslint-disable-next-line global-require, import/no-dynamic-require, security/detect-non-literal-require
    .forEach((file) => require(path.join(full, file)));
});

const REF = 'DEMO-SALES';

// a target date counts from the day the script runs: an order made from a quote is dated today
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const CUSTOMER_TYPES = ['Pelanggan', 'Unit', 'Lainnya'];

const stop = (message) => {
  console.error(`Dibatalkan: ${message}`);
  process.exitCode = 1;
};

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  try {
    const firstContact = await Contact.findOne({ contactType: { $in: CUSTOMER_TYPES } }).setOptions({ autopopulate: false });
    const site = process.argv[2] || (firstContact && String(firstContact.site));
    if (!site) return stop('belum ada pelanggan di database');

    const demoRef = new RegExp(`^${REF}`);
    if (
      (await Sale.exists({ site, customerRefNumber: demoRef })) ||
      (await SaleQuote.exists({ site, customerRefNumber: demoRef }))
    ) {
      return console.log(
        'Data demo penjualan sudah ada, tidak ada yang dibuat. Hapus dokumen DEMO-SALES dulu bila ingin mengulang.'
      );
    }

    // the service throws when the mapping does not exist at all
    const mapped = async (key) => {
      try {
        const m = await settingService.getAccountMappingByKey(site, key);
        return m && m.account && (m.account._id || m.account);
      } catch (error) {
        return null;
      }
    };
    const missing = [];
    for (const key of ['accounts_receivable', 'sales_revenue', 'sales_overpayment']) {
      if (!(await mapped(key))) missing.push(key);
    }
    if (missing.length > 0) {
      return stop(`pemetaan akun belum diatur untuk site ${site} di Pengaturan > Pemetaan Akun: ${missing.join(', ')}`);
    }

    const products = await Product.find({ site, 'sellingInfo.isSold': true }).setOptions({ autopopulate: false }).limit(2);
    if (products.length < 1) return stop('belum ada produk yang dijual');
    const user = await User.findOne({}).sort({ createdAt: 1 });
    // without any user the documents still get a creator id (nothing else reads it back)
    const userId = String(user ? user._id : new mongoose.Types.ObjectId());

    const cashId =
      (await mapped('default_deposit_account')) ||
      (await Account.findOne({ site, accountNumber: '1-10001' }).setOptions({ autopopulate: false }))?._id;
    if (!cashId) return stop('akun kas/bank untuk pembayaran tidak ditemukan (default_deposit_account atau 1-10001)');

    // customers: the site's own first, topped up with demo contacts when it has fewer than 4
    const customers = await Contact.find({ site, contactType: { $in: CUSTOMER_TYPES } })
      .setOptions({ autopopulate: false })
      .sort({ createdAt: 1 })
      .limit(4);
    const demoCustomers = [];
    for (let n = 1; customers.length < 4; n += 1) {
      const displayName = `Pelanggan Demo ${n}`;
      const existing = await Contact.findOne({ site, displayName }).setOptions({ autopopulate: false });
      if (!existing) {
        const created = await Contact.create({
          site,
          displayName,
          contactType: ['Pelanggan'],
          emails: [`demo${n}@example.test`],
        });
        demoCustomers.push(displayName);
        customers.push(created);
      } else if (!customers.some((c) => String(c._id) === String(existing._id))) {
        customers.push(existing);
      }
      if (n > 10) break;
    }
    if (customers.length < 3) return stop(`site ${site}: tidak bisa menyiapkan 3 pelanggan`);
    if (demoCustomers.length > 0) console.log(`Kontak demo dibuat: ${demoCustomers.join(', ')}`);

    const [A, B, C, D] = customers;
    const D2 = D || A;
    const P1 = products[0];
    const P2 = products[1] || products[0];
    const price = (p) => (p.sellingInfo && p.sellingInfo.unitPrice) || 500000;
    const id = (doc) => String(doc.id || doc._id);

    // dates are fixed and in the past so nothing depends on the day the script runs
    const quote = (n, customer, product, qty, over = {}) =>
      quoteService.createSaleQuote(
        {
          customer: String(customer._id),
          customerRefNumber: `${REF}-PNW-${n}`,
          transactionDate: '2026-10-01',
          validUntil: '2026-12-31',
          items: [
            { product: String(product._id), description: `Demo penawaran ${n}`, quantity: qty, unitPrice: price(product) },
          ],
          ...over,
        },
        site,
        userId
      );
    const invoice = (n, customer, product, qty, over = {}) =>
      saleService.createSale(
        {
          site,
          customer: String(customer._id),
          customerRefNumber: `${REF}-INV-${n}`,
          transactionDate: '2026-10-05',
          dueDate: '2026-11-04',
          items: [
            { product: String(product._id), description: `Demo faktur ${n}`, quantity: qty, unitPrice: price(product) },
          ],
          ...over,
        },
        userId
      );
    const pay = (sale, amount, date = '2026-10-20') =>
      paymentService.createSalePayment(
        { site, sale: id(sale), paymentDate: date, amount, depositAccount: String(cashId), autoAllocate: true },
        userId
      );
    const salesReturn = (sale, qty, settlement, date = '2026-10-25') =>
      returnService.createSaleReturn(
        {
          sale: id(sale),
          transactionDate: date,
          items: [{ saleItem: String(sale.items[0]._id), quantity: qty }],
          settlement,
          reason: 'Salah tagih',
          memo: `${REF}`,
        },
        site,
        userId
      );
    const post = (ret) => returnService.postSaleReturn(id(ret), site, userId);

    // penawaran
    await quote(1, A, P1, 2);
    const q2 = await quote(2, B, P1, 1);
    await quoteService.sendSaleQuote(id(q2), {}, site, userId);
    const q3 = await quote(3, C, P2, 3);
    await quoteService.sendSaleQuote(id(q3), {}, site, userId);
    await quoteService.acceptSaleQuote(id(q3), site, userId);
    const q4 = await quote(4, D2, P1, 1);
    await quoteService.sendSaleQuote(id(q4), {}, site, userId);
    await quoteService.rejectSaleQuote(id(q4), 'Harga di atas anggaran (data demo)', site, userId);
    const q5 = await quote(5, A, P2, 1, { transactionDate: '2026-08-01', validUntil: '2026-08-31' });
    await quoteService.sendSaleQuote(id(q5), {}, site, userId);

    // pesanan: dari penawaran yang diterima, dikonfirmasi lalu difakturkan; satu lagi masih draf
    const o1 = await orderService.createSaleOrderFromQuote(id(q3), { targetDate: inDays(14) }, site, userId);
    await orderService.sendSaleOrder(id(o1), site, userId);
    await orderService.confirmSaleOrder(id(o1), site, userId);
    await invoice(1, C, P2, 3, { saleOrder: id(o1) });
    await orderService.createSaleOrder(
      {
        customer: String(B._id),
        customerRefNumber: `${REF}-SO-2`,
        transactionDate: '2026-10-10',
        targetDate: inDays(30),
        items: [{ product: String(P1._id), quantity: 2, unitPrice: price(P1) }],
      },
      site,
      userId
    );

    // faktur
    const iUnpaid = await invoice(2, A, P1, 4);
    const iPartial = await invoice(3, B, P1, 4);
    await pay(iPartial, price(P1));
    const iPaid = await invoice(4, C, P2, 2);
    await pay(iPaid, price(P2) * 2);
    const iOpenC = await invoice(6, C, P1, 2); // masih ditagih: tempat kredit retur dipakai
    await invoice(5, D2, P1, 1, { status: 'DRAFT' });

    // retur
    await salesReturn(iPartial, 1, 'REDUCE_INVOICE', '2026-10-22'); // draf
    await post(await salesReturn(iUnpaid, 1, 'REDUCE_INVOICE')); // terbit, memotong tagihan faktur
    await post(await salesReturn(iPaid, 1, 'CUSTOMER_CREDIT', '2026-10-26')); // terbit, jadi saldo kredit
    const rUsed = await post(await salesReturn(iPaid, 1, 'CUSTOMER_CREDIT', '2026-10-27'));
    await returnService.applyReturnCredit(
      id(rUsed),
      { sale: id(iOpenC), amount: rUsed.creditRemaining, appliedAt: new Date('2026-10-28') },
      site,
      userId
    ); // selesai: kreditnya dipakai pada faktur lain milik pelanggan yang sama
    const rVoid = await post(await salesReturn(iUnpaid, 1, 'REDUCE_INVOICE', '2026-10-29'));
    await returnService.voidSaleReturn(id(rVoid), 'Salah input (data demo)', site, userId); // dibatalkan

    console.log('Data demo penjualan dibuat: 5 penawaran, 2 pesanan, 6 faktur, 5 retur.');
  } catch (error) {
    console.error('Gagal membuat data demo:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
  return null;
})();
