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

## 2. Keputusan desain

Keputusan 1, 5, 6, 7 dan 8 sudah disetujui (12 Nov 2026). Sisanya adalah pilihan teknis dari rencana ini.

1. **Metode penilaian: moving average per produk per gudang.** Alasan: paling sederhana, tidak butuh lapisan (layer) per penerimaan, cukup untuk akuntansi umum. FIFO bisa ditambah nanti karena nilai disimpan per pergerakan. *Disetujui: moving average cukup.*
2. **Sumber kebenaran kuantitas: ledger `StockMovement` append-only.** Saldo (`StockBalance`) adalah cache yang diperbarui di transaksi yang sama. Pembatalan dokumen membuat pergerakan lawan, bukan menghapus.
3. **Nilai persediaan mengikuti jurnal yang sudah ada.** Nilai pergerakan masuk dari penerimaan barang harus sama dengan nilai yang didebit ke akun persediaan, supaya saldo akun = nilai stok. Ini perlu diverifikasi karena jurnal penerimaan memakai harga PO tanpa diskon, sedangkan tagihan mengkapitalisasi diskon. Selisih tagihan terhadap penerimaan (harga dan diskon) harus ikut menyesuaikan nilai stok (lihat Fase 1, bagian "Penyesuaian nilai").
4. **Backward compatible.** Produk non-tracked tidak berubah. Produk tracked yang sudah punya riwayat jurnal tanpa kuantitas mendapat saldo awal lewat stok opname/saldo awal stok (Fase 4), bukan dihitung ulang dari jurnal lama.
5. **Multi-gudang sejak awal.** Setiap pergerakan punya gudang. Site yang hanya punya satu gudang aktif tidak perlu memilihnya di form: dokumen memakai gudang itu. Bila site punya lebih dari satu gudang aktif, `warehouse` wajib diisi di dokumen (penerimaan, retur, penjualan, transfer). Gudang default dibuat saat pertama dipakai (`ensureDefaultWarehouse`), bukan lewat migration startup, sesuai aturan CLAUDE.md untuk perubahan data massal.
6. **Stok tidak boleh negatif, tanpa pengecualian.** Tidak ada setting `allowNegativeStock`. `issue` menolak bila saldo gudang kurang (`ApiError 400`, pesan menyebut produk, gudang, saldo, dan jumlah diminta). Pembatalan dokumen yang akan membuat saldo negatif juga ditolak.
7. **Produk `isTracked` selalu barang fisik.** Tidak ada produk jasa atau sewa yang ditandai tracked, jadi tidak perlu aturan pengecualian.
8. **Hanya penjualan yang dibuat langsung di aplikasi yang mengurangi stok.** Penjualan dari sistem eksternal (`externalId` terisi atau `createdByApi`) dan semua jalur `sync*` tidak menyentuh stok dan tidak membuat jurnal HPP. Konsekuensi yang harus dipahami: untuk produk tracked, penjualan eksternal tidak mengurangi persediaan, jadi saldo stok dan saldo akun hanya akurat bila stok yang dijual lewat jalur itu dikoreksi lewat penyesuaian atau opname. Laporan menandai angka ini, dan produk yang dijual lewat kedua jalur sebaiknya ditinjau pemilik bisnis.

## 3. Model data

Semua model memakai plugin standar (`toJSON`, `paginate`, `autoPopulate`, `mongooseDelete`), `timestamps`, dan filter `deleted: false`, mengikuti [agent.instructions.md](../agent.instructions.md).

### 3.1 `Warehouse` (`src/modules/warehouse/`)
`site`, `code` (unik per site), `name`, `address`, `isDefault`, `isActive`. Hanya satu `isDefault` per site (indeks parsial). Gudang yang sudah punya pergerakan atau saldo tidak bisa dihapus, hanya dinonaktifkan. Gudang tidak bisa dinonaktifkan selama saldonya tidak nol.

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

### 3.4 `StockTransfer` (Fase 3), `StockAdjustment` dan `StockOpname` (Fase 4)
Dokumen dengan item, status (`DRAFT`, `POSTED`, `VOID`), dan `journalTransaction`. Nomor dokumen lewat `generatePurchaseNumber`-style generator (tambahkan tipe `stockAdjustment`, `stockOpname` ke `NumberFormat`).

## 4. Service inti (`src/modules/stock/stock.service.js`)

API internal, selalu menerima `session` dari pemanggil (tidak membuka transaksi sendiri):

- `receive({ site, product, warehouse, quantity, value, date, source, session })`: menambah saldo, menghitung ulang `avgCost = (value lama + value baru) / (qty lama + qty baru)`.
- `issue({ site, product, warehouse, quantity, date, source, session })`: mengeluarkan pada `avgCost` saat itu, mengembalikan `{ quantity, unitCost, value }` untuk dipakai jurnal HPP. Menolak bila saldo gudang kurang (`ApiError 400`).
- `reverse({ site, source, session })`: membuat pergerakan lawan untuk semua pergerakan sebuah dokumen. Untuk pembatalan penjualan, stok kembali pada **biaya aslinya** (bukan avgCost sekarang), supaya jurnal pembalik HPP sama persis.
- `getBalance`, `getStockCard`, `getValuation`.

Concurrency: update `StockBalance` memakai `findOneAndUpdate` atomik di dalam transaksi Mongo; dua penjualan bersamaan pada produk yang sama saling menunggu lewat write conflict dan di-retry satu kali oleh service.

Backdate: pergerakan dengan tanggal mundur **tidak** menghitung ulang riwayat. Aturan: `movementDate` tidak boleh lebih awal dari pergerakan terakhir produk di gudang itu (ditolak dengan pesan jelas). Recompute riwayat sengaja ditunda karena mahal dan berisiko, dan dengan larangan stok negatif, backdate akan bisa membuat saldo historis negatif.

## 5. Fase pengerjaan

Tiap fase bisa dirilis sendiri dan diuji sendiri. Karena push ke `main-backend`/staging auto-deploy, tiap fase harus aman bila berhenti di situ.

### Fase 0: Fondasi (tanpa perubahan perilaku) — **sudah dikerjakan di working tree, belum di-commit**

Catatan penyimpangan dari rencana awal: menu hanya `STOCK` (`JP-STOCK`, dipakai langsung oleh route gudang), tanpa sub menu `STOCK_WAREHOUSE`; jenis pergerakan pembalikan memakai satu tipe `REVERSAL` (+ `isReversal`, `reversalOf`) alih-alih `*_REVERSAL`; setting bernama `stockDeductOnSale` di General Setting; mapping HPP bernama `sales_cogs` (akun seed baru `5-10006 Harga Pokok Penjualan Barang`, hanya ada di site baru, site lama perlu memilih akunnya di Pengaturan akun); retry konflik transaksi lewat `stock.service.runInTransaction` (pemanggil yang memiliki transaksi); pemeriksaan tanggal mundur per hari, bukan per jam.
- Modul `warehouse` (model, service, controller, routes, validations, `index.js`), daftarkan di `src/routes/v1/index.js`.
- Model `StockMovement`, `StockBalance`, dan `stock.service.js` dengan unit test penuh (rata-rata bergerak, pembulatan, saldo negatif, reverse).
- `ensureDefaultWarehouse(site)` (idempotent, dipanggil lazy) dan skrip `scripts/` untuk membuat gudang default di semua site sekaligus, dengan dry-run dan `--apply`. Jangan di `src/models/migrations/index.js`.
- Setting site `stock.deductOnSale` (default `false`).
- Mapping akun baru di `DEFAULT_ACCOUNT_MAPPINGS`: `inventory_adjustment` (selisih stok / penyesuaian persediaan) dan, bila belum ada, `cogs` (HPP penjualan). Cek `purchase_cogs` dulu: namanya untuk pembelian non-stok, jangan dipakai ulang untuk HPP penjualan. Akun default harus akun yang bisa diposting (bukan head); cek terhadap `account_migrations_data.json`.
- **Referensi akun:** setiap field baru bertipe `ref: 'Account'` (mis. di `StockAdjustment`) didaftarkan di `ACCOUNT_REFERENCES` (`src/modules/account/account.references.js`) dan divalidasi dengan `assertPostableAccounts` saat create/update. Jurnal hanya lewat `createJournalTransaction`.
- Logika hitung (moving average, pembulatan, validasi saldo) ditaruh di file murni tanpa mongoose (`stock.calc.js`) supaya bisa diuji di Jest 26.
- **Permission (wajib, lihat CLAUDE.md):** menu baru `STOCK` (`JP-STOCK`) dengan sub menu: `STOCK_WAREHOUSE` (`JP-STOCK-WH`), `STOCK_CARD` (`JP-STOCK-CARD`, hanya `r`), `STOCK_ADJUSTMENT` (`JP-STOCK-ADJ`), `STOCK_OPNAME` (`JP-STOCK-OPN`). Tambahkan ke `src/constant/roles.js`, `menu.migration.js` (dengan `description` dan `actions` berbahasa awam), dan `menuAccessRolePermission.migration.js`. Hanya buat sub menu yang route-nya ada di fase itu: di Fase 0 cukup `STOCK` dan `STOCK_WAREHOUSE`; `STOCK_CARD` di Fase 1, `STOCK_TRANSFER` di Fase 3, `STOCK_ADJUSTMENT` dan `STOCK_OPNAME` di Fase 4.
- Verifikasi: `npm run check:permissions`, `npm run lint`, unit test.

### Fase 1: Pembelian menambah stok
- `goodsReceipt.service.createGoodsReceipt`: untuk item yang `isInventory`, panggil `stock.receive` di transaksi yang sama. Nilai = `accrualAmount` (sama dengan nilai debit persediaan di jurnal). Tambahkan `warehouse` ke body dan item `GoodsReceipt` (aturan di keputusan 5).
- `voidGoodsReceipt`: `stock.reverse`. Tolak pembatalan bila stok yang diterima sudah terpakai sehingga saldo akan negatif (pesan: "Stok sudah terpakai, tidak bisa dibatalkan").
- `purchaseReturn.postPurchaseReturn`: `stock.issue` (retur keluar) untuk item tracked, pada biaya rata-rata saat itu. Karena jurnal retur membalik nilai tagihan, bila `value` stok keluar berbeda dari nilai jurnal, selisihnya diposting ke `inventory_adjustment` dalam jurnal yang sama (dan dicatat di log). `voidPurchaseReturn` membalik.
- Penyesuaian nilai: selisih antara nilai penerimaan (harga PO, tanpa diskon) dan nilai tagihan (setelah diskon yang dikapitalisasi) saat `verifyPurchaseBill` dicatat sebagai pergerakan nilai-saja (`quantity = 0`, `value = selisih`) agar `StockBalance.value` tetap sama dengan saldo akun persediaan. **Ini bagian paling berisiko di fase 1; kerjakan dan uji terpisah dengan kasus: diskon, harga tagihan ≠ harga PO, tagihan sebagian, retur setelah tagihan.**
- Laporan: `GET /v1/stock/balances` dan `GET /v1/stock/cards` (hanya baca). Angka uang memakai `decimalPrecision` site: ambil sekali per request dengan `settingService.getDecimalPrecision(site)`, bulatkan dengan `roundMoney`, jumlahkan dari nilai mentah, dan sertakan `precision` di respons (aturan CLAUDE.md). Pembulatan di `StockMovement` tetap 2 desimal karena itu cara data disimpan.
- Menu `STOCK_CARD` mulai dipakai di sini.

### Fase 2: Penjualan dari aplikasi mengurangi stok dan mencatat HPP
Ini mengubah modul penjualan yang sudah berjalan. Di belakang setting site `stock.deductOnSale` (default `false`), agar rilis ke staging tidak mengubah perilaku sebelum diaktifkan.
- **Lingkup:** hanya penjualan tanpa `externalId` dan bukan `createdByApi` (keputusan 8). Satu fungsi murni `isStockAffectingSale(sale)` menentukan ini dan dipakai semua jalur. Jalur `syncSaleAddItem`, `syncSaleRemoveItem`, `syncSaleAdjustment`, dan `syncLateFee` tidak disentuh, jadi inventarisasi jalur berkurang: yang perlu ditangani hanya `postSaleJournals` (via `sendSale` dan `createSale`), `updateSaleById`, `deleteSaleById`, dan `voidSaleById`. Verifikasi dengan grep bahwa tidak ada jalur lain yang mengubah `items` penjualan aplikasi.
- Tambahkan `warehouse` ke item penjualan (aturan keputusan 5).
- `postSaleJournals` membuat satu jurnal per item. Untuk item produk tracked, tambahkan baris HPP ke jurnal item yang sama: Dr `cogs` / Cr akun persediaan produk, sebesar `value` dari `stock.issue`. Jurnal tetap seimbang dan `voidSaleById` yang memanggil `voidJournalTransaction` ikut membalik HPP.
- `sendSale` sudah atomik (`isAtomic: true`) dan menjadi titik pengeluaran stok. Jalur `createSale` non-atomik (error jurnal hanya di-log) tidak boleh mengeluarkan stok bila jurnal gagal: untuk produk tracked, kegagalan jurnal HPP atau stok kurang menggagalkan seluruh transaksi.
- Stok kurang: `sendSale` ditolak dengan daftar produk dan gudang yang kurang (semua sekaligus, bukan satu per satu).
- `voidSaleById`: `stock.reverse` dengan biaya asli. Saat ini void tidak transaksional (status disimpan lalu jurnal dibatalkan, error jurnal hanya di-log). Bungkus void (status, jurnal, stok) dalam satu transaksi. **Ini perbaikan terpisah yang dikerjakan dan dirilis lebih dulu**, juga untuk penjualan eksternal tanpa menyentuh stok.
- `deleteSaleById` dan `updateSaleById` pada penjualan yang sudah `SENT`: tolak perubahan item/jumlah, atau kembalikan stok dan keluarkan ulang dalam satu transaksi. Pilih setelah membaca perilaku yang ada.
- Penjualan yang sudah terkirim sebelum flag diaktifkan tidak punya pergerakan stok; void-nya tidak boleh mencoba `reverse` (cek keberadaan pergerakan sumber).
- Retur penjualan: belum ada modul, di luar lingkup.
- `minStock`: peringatan di respons bila saldo setelah penjualan di bawah `minStock` (tidak memblokir).

### Fase 3: Multi-gudang dan transfer antar gudang
- Model `StockTransfer`: `site`, `transactionNumber`, `transactionDate`, `fromWarehouse`, `toWarehouse` (harus beda), `items[{product, quantity}]`, status (`POSTED`, `VOID`), `memo`. Nomor lewat generator yang sama (tambah tipe `stockTransfer`).
- Transfer langsung (tanpa status "dalam perjalanan"): satu transaksi membuat `TRANSFER_OUT` di gudang asal pada `avgCost` asal, dan `TRANSFER_IN` di gudang tujuan dengan nilai yang sama, lalu menghitung ulang rata-rata tujuan.
- **Tanpa jurnal.** Akun persediaan melekat pada produk (`inventoryInfo.inventoryAccount`), bukan gudang, jadi transfer tidak mengubah saldo akun. Jika nanti akun persediaan dibuat per gudang, transfer akan butuh jurnal; itu di luar rencana ini.
- Menolak bila stok asal kurang. `void` membalik kedua sisi dan ditolak bila stok di gudang tujuan sudah terpakai.
- Periode tertutup tetap diperiksa (`assertPeriodOpen`) walau tanpa jurnal, supaya konsisten dengan laporan.
- Menu `STOCK_TRANSFER` (c, r, d untuk void; tidak ada update karena dokumen diposting langsung).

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
| `STOCK_TRANSFER` | c, r, d (void) | Admin, Accounting |
| `STOCK_ADJUSTMENT` | c, r, d (void) | Admin, Accounting |
| `STOCK_OPNAME` | c, r, u, d | Admin, Accounting |

Role yang tepat harus disesuaikan dengan `dataPermission` yang sudah ada; cek dulu isi `menuAccessRolePermission.migration.js`. Penerimaan barang dan retur pembelian tetap memakai menu pembelian yang ada (tidak menambah menu), karena efek stok adalah bagian dari dokumen itu. Setiap route baru pakai `auth()` + `menuAccess(...)`; jalankan `npm run check:permissions`. Frontend (`~/Projects/Indoland/accounting`) perlu halaman dan `$can(menuId, flag)` untuk tiap menu.

## 7. Pengujian

- Unit: perhitungan rata-rata bergerak (urutan pergerakan, pembulatan 2 desimal, `QTY_PRECISION = 4`), `issue` melebihi stok, `reverse` memakai biaya asli, idempotensi via indeks sumber.
- Unit jurnal: HPP seimbang (debit = kredit); nilai debit persediaan penerimaan = `value` pergerakan.
- Integrasi alur: PO → penerimaan → tagihan → retur → void masing-masing; penjualan → void; penjualan melebihi stok ditolak (seluruh transaksi batal, tidak ada pergerakan atau jurnal tersisa); transfer antar gudang dan void-nya; penjualan eksternal tidak membuat pergerakan stok.
- Unit presisi: builder laporan stok diuji dengan `precision` selain 2 (pola `tests/unit/utils/reportPrecision.test.js`).
- Properti rekonsiliasi: setelah rangkaian operasi acak, `sum(StockMovement.value)` per produk = `StockBalance.value`, dan nilai total = saldo akun persediaan.
- **Peringatan lingkungan uji:** test integrasi menghapus DB dev, dan Jest 26 tidak bisa memuat mongoose di Node 26 (lihat catatan memori). Jalankan test integrasi hanya pada DB uji terpisah, dan siapkan Node versi yang kompatibel.

## 8. Risiko dan hal yang belum diputuskan

| Risiko | Mitigasi |
|---|---|
| Nilai stok menyimpang dari saldo akun karena selisih diskon/harga tagihan | Pergerakan nilai-saja saat verifikasi tagihan; laporan rekonsiliasi; uji kasus khusus |
| Jalur penjualan aplikasi (`sendSale`, `createSale` non-atomik, update, delete, void) | `isStockAffectingSale` satu pintu; flag `stock.deductOnSale`; satu helper `applySaleStock` untuk semua jalur |
| Penjualan eksternal tidak mengurangi stok (keputusan 8) | Terdokumentasi; koreksi lewat penyesuaian/opname; laporan rekonsiliasi menampilkan selisih |
| Stok tidak boleh negatif menolak penjualan yang sah karena penerimaan belum diinput | Pesan error jelas; penerimaan harus diinput lebih dulu; tidak ada bypass |
| Void penjualan sekarang tidak transaksional | Perbaiki lebih dulu sebagai PR tersendiri |
| Race condition dua penjualan bersamaan | Update atomik dalam transaksi + retry |
| Data lama tanpa kuantitas | Dokumen saldo awal stok dengan pembandingan terhadap saldo akun, tanpa jurnal otomatis |
| Deploy otomatis saat push | Setiap fase di belakang flag atau tanpa perubahan perilaku; migration idempotent |
| Periode akuntansi tertutup | Semua pergerakan memanggil `assertPeriodOpen` (pola `purchase.common`) sebelum menulis |

Tidak ada pertanyaan terbuka tersisa. Satu hal yang tetap perlu dikonfirmasi pemilik bisnis sebelum Fase 2 diaktifkan di production: dampak keputusan 8 pada produk yang dijual lewat aplikasi dan sistem eksternal sekaligus.
