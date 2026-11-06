# Rencana Implementasi Modul Stok (Persediaan)

Status: **usulan, belum dikerjakan**. Dokumen ini melanjutkan batasan "tanpa stok" di [PURCHASE_MODULE.md](PURCHASE_MODULE.md).

## 1. Latar belakang dan kondisi sekarang

Persediaan saat ini hanya nilai di jurnal, tidak ada kuantitas.

| Titik | Perilaku sekarang | File |
|---|---|---|
| Penerimaan barang | Dr akun persediaan (produk `inventoryInfo.isTracked`) atau beban, Cr `purchase_unbilled_payable`. Nilai diambil dari harga PO tanpa pajak dan diskon. | `src/modules/goodsReceipt/goodsReceipt.service.js`, `goodsReceipt.journal.js` |
| Pemilihan akun | `resolveItemAccounts`: produk tracked memakai `inventoryInfo.inventoryAccount`, fallback mapping `inventory`. | `src/modules/purchase/purchaseAccounts.js` |
| Tagihan vendor | Membersihkan akrual dengan akun yang sama. Diskon produk tracked dikapitalisasi (`capitalizeDiscount`). | `src/modules/purchaseBill/purchaseBill.service.js` |
| Retur pembelian | Membalik jurnal tagihan untuk bagian yang diretur. Tidak ada pergerakan kuantitas. | `src/modules/purchaseReturn/purchaseReturn.service.js` |
| Penjualan | Jurnal per item: Dr piutang, Cr pendapatan, Cr pajak. Tidak ada HPP dan tidak ada pengurangan stok. Jurnal dibuat saat `sendSale`, dibatalkan saat `voidSaleById`. | `src/modules/sale/sale.service.js` (`postSaleJournals`) |
| Produk | Sudah ada `inventoryInfo.{isTracked, inventoryAccount, minStock}`. `minStock` belum dipakai. | `src/modules/product/product.model.js` |
| Mapping akun | Sudah ada `inventory`, `inventory_general`, `inventory_damaged`, `inventory_production`, `purchase_cogs`. Belum ada mapping untuk selisih stok. | `src/modules/setting/setting.service.js` |

Belum ada: model gudang, pergerakan stok, penilaian (FIFO/average), laporan kartu stok, stok opname, validasi stok saat jual.

## 2. Keputusan desain (perlu persetujuan sebelum mulai)

1. **Metode penilaian: moving average per produk per gudang.** Alasan: paling sederhana, tidak butuh lapisan (layer) per penerimaan, cukup untuk akuntansi umum. FIFO bisa ditambah nanti karena nilai disimpan per pergerakan. *Jika bisnis wajib FIFO, ini mengubah Fase 1 dan 2 secara signifikan.*
2. **Sumber kebenaran kuantitas: ledger `StockMovement` append-only.** Saldo (`StockBalance`) adalah cache yang diperbarui di transaksi yang sama. Pembatalan dokumen membuat pergerakan lawan, bukan menghapus.
3. **Nilai persediaan mengikuti jurnal yang sudah ada.** Nilai pergerakan masuk dari penerimaan barang harus sama dengan nilai yang didebit ke akun persediaan, supaya saldo akun = nilai stok. Ini perlu diverifikasi karena jurnal penerimaan memakai harga PO tanpa diskon, sedangkan tagihan mengkapitalisasi diskon. Selisih tagihan terhadap penerimaan (harga dan diskon) harus ikut menyesuaikan nilai stok (lihat Fase 1, bagian "Penyesuaian nilai").
4. **Backward compatible.** Produk non-tracked tidak berubah. Produk tracked yang sudah punya riwayat jurnal tanpa kuantitas mendapat saldo awal lewat stok opname/saldo awal stok (Fase 4), bukan dihitung ulang dari jurnal lama.
5. **Gudang opsional di awal.** Satu gudang default per site dibuat otomatis, sehingga alur yang ada tidak perlu memilih gudang. Multi-gudang dan transfer menyusul.
6. **Penjualan yang melebihi stok:** setting per site `allowNegativeStock` (default `false`). Jika `true`, HPP memakai biaya rata-rata terakhir.

## 3. Model data

Semua model memakai plugin standar (`toJSON`, `paginate`, `autoPopulate`, `mongooseDelete`), `timestamps`, dan filter `deleted: false`, mengikuti [agent.instructions.md](../agent.instructions.md).

### 3.1 `Warehouse` (`src/modules/warehouse/`)
`site`, `code` (unik per site), `name`, `address`, `isDefault`, `isActive`. Hanya satu `isDefault` per site (indeks parsial). Gudang yang sudah punya pergerakan tidak bisa dihapus, hanya dinonaktifkan.

### 3.2 `StockMovement` (`src/modules/stock/stockMovement.model.js`)
| Field | Keterangan |
|---|---|
| `site`, `product`, `warehouse` | wajib |
| `movementDate` | tanggal efektif (dipakai kartu stok) |
| `type` | `RECEIPT`, `RECEIPT_REVERSAL`, `PURCHASE_RETURN`, `PURCHASE_RETURN_REVERSAL`, `SALE`, `SALE_REVERSAL`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `OPENING`, `TRANSFER_IN`, `TRANSFER_OUT` |
| `quantity` | bertanda: positif masuk, negatif keluar |
| `unitCost`, `value` | `value` bertanda, sama arah dengan `quantity`. Dibulatkan dengan `round(x, 2)`. |
| `runningQty`, `runningValue`, `avgCost` | saldo setelah pergerakan ini (snapshot untuk kartu stok) |
| `sourceType`, `sourceId`, `sourceItemId` | dokumen asal; indeks unik `{site, sourceType, sourceId, sourceItemId}` agar idempotent |
| `journalTransaction` | jurnal terkait bila ada |
| `reversalOf` | pergerakan yang dibalik |

Indeks: `{site, product, warehouse, movementDate, createdAt}` untuk kartu stok.

### 3.3 `StockBalance`
`site`, `product`, `warehouse`, `quantity`, `value`, `avgCost`. Unik per `{site, product, warehouse}`. Hanya diubah oleh `stock.service` di dalam transaksi pemanggil. Ada skrip rekonsiliasi (Fase 5) untuk membandingkan dengan jumlah `StockMovement`.

### 3.4 `StockAdjustment` dan `StockOpname` (Fase 4)
Dokumen dengan item, status (`DRAFT`, `POSTED`, `VOID`), dan `journalTransaction`. Nomor dokumen lewat `generatePurchaseNumber`-style generator (tambahkan tipe `stockAdjustment`, `stockOpname` ke `NumberFormat`).

## 4. Service inti (`src/modules/stock/stock.service.js`)

API internal, selalu menerima `session` dari pemanggil (tidak membuka transaksi sendiri):

- `receive({ site, product, warehouse, quantity, value, date, source, session })`: menambah saldo, menghitung ulang `avgCost = (value lama + value baru) / (qty lama + qty baru)`.
- `issue({ site, product, warehouse, quantity, date, source, session })`: mengeluarkan pada `avgCost` saat itu, mengembalikan `{ quantity, unitCost, value }` untuk dipakai jurnal HPP. Menolak bila saldo kurang dan `allowNegativeStock=false` (`ApiError 400`).
- `reverse({ site, source, session })`: membuat pergerakan lawan untuk semua pergerakan sebuah dokumen. Untuk pembatalan penjualan, stok kembali pada **biaya aslinya** (bukan avgCost sekarang), supaya jurnal pembalik HPP sama persis.
- `getBalance`, `getStockCard`, `getValuation`.

Concurrency: update `StockBalance` memakai `findOneAndUpdate` atomik di dalam transaksi Mongo; dua penjualan bersamaan pada produk yang sama saling menunggu lewat write conflict dan di-retry satu kali oleh service.

Backdate: pergerakan dengan tanggal mundur **tidak** menghitung ulang riwayat. Aturan: tanggal tidak boleh sebelum pergerakan terakhir produk tersebut kecuali periode masih terbuka dan user punya hak khusus (lihat 6). Alternatifnya adalah recompute, yang sengaja ditunda karena mahal dan berisiko.

## 5. Fase pengerjaan

Tiap fase bisa dirilis sendiri dan diuji sendiri. Karena push ke `main-backend`/staging auto-deploy, tiap fase harus aman bila berhenti di situ.

### Fase 0: Fondasi (tanpa perubahan perilaku)
- Modul `warehouse` (model, service, controller, routes, validations, `index.js`), daftarkan di `src/routes/v1/index.js`.
- Model `StockMovement`, `StockBalance`, dan `stock.service.js` dengan unit test penuh (rata-rata bergerak, pembulatan, saldo negatif, reverse).
- Migration: buat gudang default per site; tambahkan setting `allowNegativeStock`.
- Mapping akun baru: `inventory_adjustment` (selisih stok / penyesuaian persediaan) dan, bila belum ada, `cogs` (HPP penjualan). Cek `purchase_cogs` dulu: namanya untuk pembelian non-stok, jangan dipakai ulang untuk HPP penjualan.
- **Permission (wajib, lihat CLAUDE.md):** menu baru `STOCK` (`JP-STOCK`) dengan sub menu: `STOCK_WAREHOUSE` (`JP-STOCK-WH`), `STOCK_CARD` (`JP-STOCK-CARD`, hanya `r`), `STOCK_ADJUSTMENT` (`JP-STOCK-ADJ`), `STOCK_OPNAME` (`JP-STOCK-OPN`). Tambahkan ke `src/constant/roles.js`, `menu.migration.js` (dengan `description` dan `actions` berbahasa awam), dan `menuAccessRolePermission.migration.js`. Hanya buat sub menu yang route-nya ada di fase itu; sub menu Adjustment dan Opname dibuat di Fase 4, bukan sekarang.
- Verifikasi: `npm run check:permissions`, `npm run lint`, unit test.

### Fase 1: Pembelian menambah stok
- `goodsReceipt.service.createGoodsReceipt`: untuk item yang `isInventory`, panggil `stock.receive` di transaksi yang sama. Nilai = `accrualAmount` (sama dengan nilai debit persediaan di jurnal). Tambahkan `warehouse` ke body dan item `GoodsReceipt` (opsional, default gudang default).
- `voidGoodsReceipt`: `stock.reverse`. Tolak pembatalan bila stok yang diterima sudah terpakai sehingga saldo akan negatif (pesan: "Stok sudah terpakai, tidak bisa dibatalkan").
- `purchaseReturn.postPurchaseReturn`: `stock.issue` (retur keluar) untuk item tracked, pada biaya rata-rata saat itu. Karena jurnal retur membalik nilai tagihan, bila `value` stok keluar berbeda dari nilai jurnal, selisihnya diposting ke `inventory_adjustment` dalam jurnal yang sama (dan dicatat di log). `voidPurchaseReturn` membalik.
- Penyesuaian nilai: selisih antara nilai penerimaan (harga PO, tanpa diskon) dan nilai tagihan (setelah diskon yang dikapitalisasi) saat `verifyPurchaseBill` dicatat sebagai pergerakan nilai-saja (`quantity = 0`, `value = selisih`) agar `StockBalance.value` tetap sama dengan saldo akun persediaan. **Ini bagian paling berisiko di fase 1; kerjakan dan uji terpisah dengan kasus: diskon, harga tagihan ≠ harga PO, tagihan sebagian, retur setelah tagihan.**
- Laporan: `GET /v1/stock/balances` dan `GET /v1/stock/cards` (hanya baca).
- Menu `STOCK_CARD` mulai dipakai di sini.

### Fase 2: Penjualan mengurangi stok dan mencatat HPP
Ini mengubah modul penjualan yang sudah berjalan. Lakukan dengan hati-hati dan di belakang setting per site `stock.deductOnSale` (default `false`), agar rilis ke staging tidak mengubah perilaku sebelum diaktifkan.
- `postSaleJournals` saat ini membuat satu jurnal per item. Untuk item produk tracked, tambahkan baris HPP ke jurnal item yang sama: Dr `cogs` / Cr akun persediaan produk, sebesar `value` dari `stock.issue`. Satu jurnal per item tetap seimbang dan `voidSaleById` yang sudah memanggil `voidJournalTransaction` ikut membalik HPP.
- `sendSale` sudah atomik (`isAtomic: true`); jalur ini diprioritaskan. Jalur `createSale` yang non-atomik (error jurnal hanya di-log) tidak boleh mengeluarkan stok bila jurnal gagal: untuk produk tracked, jurnal HPP gagal harus menggagalkan seluruh transaksi.
- `voidSaleById`: panggil `stock.reverse` dengan biaya asli. Saat ini void tidak memakai transaksi sama sekali; bungkus void (status, jurnal, stok) dalam satu transaksi. Ini perbaikan terpisah yang perlu dilakukan lebih dulu.
- Jalur lain yang mengubah item penjualan: `syncSaleAddItem`, `syncSaleRemoveItem`, `syncSaleAdjustment`, `updateSaleById`. Masing-masing harus menambah atau mengembalikan stok. Inventarisasi semuanya sebelum mulai; jangan ada jalur yang lolos.
- Retur penjualan: belum ada modul. Di luar lingkup; jika dibutuhkan, jadi fase tersendiri.
- Validasi stok kurang dan `minStock`: response peringatan saat stok di bawah `minStock` (tidak memblokir).

### Fase 3: Transfer antar gudang
Model `StockTransfer` (Dr/Cr akun sama, jadi tanpa jurnal bila akun persediaan produk sama; dengan jurnal bila beda). Pergerakan `TRANSFER_OUT` dan `TRANSFER_IN` pada biaya yang sama. Menu `STOCK_TRANSFER`.

### Fase 4: Penyesuaian stok dan stok opname
- `StockAdjustment`: tambah/kurang stok manual dengan alasan, jurnal ke `inventory_adjustment`. Dibuat `DRAFT`, diposting oleh orang lain bila `getSegregationOfDuties` aktif (ikuti pola retur pembelian). Pertimbangkan masuk alur approval (`src/modules/approval`).
- `StockOpname`: hitung fisik per gudang, selisih otomatis menjadi penyesuaian saat diposting.
- **Saldo awal stok** untuk produk tracked yang sudah punya saldo di akun persediaan: dokumen `OPENING` yang membandingkan nilai dengan saldo akun, dan selisihnya ditampilkan sebelum diposting (jangan memposting jurnal otomatis tanpa konfirmasi, karena saldo akun sudah ada).
- Menu `STOCK_ADJUSTMENT` dan `STOCK_OPNAME`, aksi void di bawah hak `delete`.

### Fase 5: Laporan dan rekonsiliasi
- Kartu stok per produk (saldo awal, masuk, keluar, saldo, nilai), valuasi persediaan per tanggal, stok di bawah minimum.
- Laporan rekonsiliasi: nilai `StockBalance` per akun persediaan vs saldo akun di buku besar. Perbedaan ditampilkan, bukan diperbaiki otomatis.
- Skrip `scripts/` untuk membangun ulang `StockBalance` dari `StockMovement` dan membandingkannya (read-only secara default).
- Ekspor Excel mengikuti pola laporan yang ada; ekspor di bawah hak `read`.

## 6. Permission ringkas

| Menu | Hak yang dipakai | Role default |
|---|---|---|
| `STOCK_WAREHOUSE` | c, r, u, d | Admin, Accounting |
| `STOCK_CARD` | r | Admin, Accounting, Purchasing, Sales (baca) |
| `STOCK_TRANSFER` | c, r, u, d | Admin, Accounting |
| `STOCK_ADJUSTMENT` | c, r, d (void) | Admin, Accounting |
| `STOCK_OPNAME` | c, r, u, d | Admin, Accounting |

Role yang tepat harus disesuaikan dengan `dataPermission` yang sudah ada; cek dulu isi `menuAccessRolePermission.migration.js`. Penerimaan barang dan retur pembelian tetap memakai menu pembelian yang ada (tidak menambah menu), karena efek stok adalah bagian dari dokumen itu. Setiap route baru pakai `auth()` + `menuAccess(...)`; jalankan `npm run check:permissions`. Frontend (`~/Projects/Indoland/accounting`) perlu halaman dan `$can(menuId, flag)` untuk tiap menu.

## 7. Pengujian

- Unit: perhitungan rata-rata bergerak (urutan pergerakan, pembulatan 2 desimal, `QTY_PRECISION = 4`), `issue` melebihi stok, `reverse` memakai biaya asli, idempotensi via indeks sumber.
- Unit jurnal: HPP seimbang (debit = kredit); nilai debit persediaan penerimaan = `value` pergerakan.
- Integrasi alur: PO → penerimaan → tagihan → retur → void masing-masing; penjualan → void; penjualan melebihi stok dengan `allowNegativeStock` false dan true.
- Properti rekonsiliasi: setelah rangkaian operasi acak, `sum(StockMovement.value)` per produk = `StockBalance.value`, dan nilai total = saldo akun persediaan.
- **Peringatan lingkungan uji:** test integrasi menghapus DB dev, dan Jest 26 tidak bisa memuat mongoose di Node 26 (lihat catatan memori). Jalankan test integrasi hanya pada DB uji terpisah, dan siapkan Node versi yang kompatibel.

## 8. Risiko dan hal yang belum diputuskan

| Risiko | Mitigasi |
|---|---|
| Nilai stok menyimpang dari saldo akun karena selisih diskon/harga tagihan | Pergerakan nilai-saja saat verifikasi tagihan; laporan rekonsiliasi; uji kasus khusus |
| Jalur penjualan banyak (`sync*`, `update`, non-atomik) | Inventarisasi lengkap sebelum Fase 2; flag `stock.deductOnSale`; satu helper `applySaleStock` yang dipakai semua jalur |
| Void penjualan sekarang tidak transaksional | Perbaiki lebih dulu sebagai PR tersendiri |
| Race condition dua penjualan bersamaan | Update atomik dalam transaksi + retry |
| Data lama tanpa kuantitas | Dokumen saldo awal stok dengan pembandingan terhadap saldo akun, tanpa jurnal otomatis |
| Deploy otomatis saat push | Setiap fase di belakang flag atau tanpa perubahan perilaku; migration idempotent |
| Periode akuntansi tertutup | Semua pergerakan memanggil `assertPeriodOpen` (pola `purchase.common`) sebelum menulis |

Pertanyaan terbuka untuk Anda:
1. Moving average cukup, atau FIFO wajib?
2. Apakah multi-gudang dan transfer (Fase 3) dibutuhkan sekarang, atau satu gudang per site cukup untuk rilis pertama?
3. Boleh penjualan membuat stok negatif (`allowNegativeStock`), atau harus diblokir?
4. Apakah ada produk jasa/sewa yang `isTracked` tetapi tidak punya kuantitas fisik? Itu mempengaruhi aturan Fase 2.
5. Penjualan dari sistem eksternal (`externalId`, `sync*`) harus ikut mengurangi stok sejak awal, atau hanya penjualan yang dibuat langsung di aplikasi?
