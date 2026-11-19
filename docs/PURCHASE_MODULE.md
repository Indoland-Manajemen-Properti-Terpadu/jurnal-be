# Modul Pembelian (Procure-to-Pay)

Dokumen ini menjelaskan alur lengkap fitur pembelian di `jurnal-be`: dari permintaan pembelian (PR) sampai hutang lunas dan jurnalnya. Semua nama menu, status, endpoint, dan akun di bawah diambil dari kode.

## Daftar isi

1. [Gambaran umum](#1-gambaran-umum)
2. [Dokumen dan status](#2-dokumen-dan-status)
3. [Alur langkah demi langkah](#3-alur-langkah-demi-langkah)
4. [Persetujuan (Alur Persetujuan)](#4-persetujuan-alur-persetujuan)
5. [Perhitungan nominal](#5-perhitungan-nominal)
6. [Jurnal akuntansi](#6-jurnal-akuntansi)
7. [Retur, uang muka, dan kredit vendor](#7-retur-uang-muka-dan-kredit-vendor)
8. [Aturan kontrol dan pembatalan (void)](#8-aturan-kontrol-dan-pembatalan-void)
9. [Laporan dan cetak](#9-laporan-dan-cetak)
10. [Hak akses (RBAC)](#10-hak-akses-rbac)
11. [Pengaturan yang memengaruhi pembelian](#11-pengaturan-yang-memengaruhi-pembelian)
12. [Daftar endpoint](#12-daftar-endpoint)
13. [Contoh angka dari awal sampai lunas](#13-contoh-angka-dari-awal-sampai-lunas)
14. [Deploy, migrasi, dan batasan](#14-deploy-migrasi-dan-batasan)

---

## 1. Gambaran umum

Alur yang dibangun mengikuti proses pengadaan perusahaan:

```mermaid
flowchart TD
    PR["PR (FPPBJ)"] --> APR_PR{"Approval PR"}
    APR_PR -->|ditolak| PR
    APR_PR -->|"disetujui, mode DIRECT"| PO
    APR_PR -->|"disetujui, mode WITH_QUOTATION"| Q["Isi penawaran vendor<br/>lalu pilih vendor"]
    Q --> PO["PO (dibuat dari PR)"]
    PO --> APR_PO{"Approval PO"}
    APR_PO -->|ditolak| PO
    APR_PO -->|disetujui| GR["Penerimaan barang/jasa<br/>(jurnal: hutang belum ditagih)"]
    GR --> BILL["Tagihan vendor (draft)"]
    BILL --> VER["Verifikasi AP<br/>(3-way match, jurnal hutang usaha)"]
    VER --> PAY["Payment voucher"]
    PAY --> APR_PAY{"Approval pembayaran"}
    APR_PAY -->|ditolak| PAY
    APR_PAY -->|disetujui| PAID["Bayar<br/>(jurnal: hutang usaha ke kas/bank)"]
```

Dokumen pendukung di luar jalur utama: **retur pembelian** (debit note), **uang muka** (voucher jenis `ADVANCE`), dan **alokasi kredit** ke tagihan.

Prinsip yang dipegang seluruh modul:

- **Akrual.** Barang yang sudah diterima diakui sebagai beban atau persediaan dan hutang belum ditagih sebelum faktur vendor datang.
- **Satu jurnal per dokumen**, dibuat dalam transaksi database yang sama dengan perubahan status dokumennya. Jurnal gagal berarti dokumen tidak berubah.
- **Void tidak menghapus.** Pembatalan membuat jurnal pembalik dan mengembalikan angka dokumen terkait.
- **Hanya nilai, tanpa stok.** Persediaan dicatat dalam rupiah. Tidak ada buku besar kuantitas barang atau gudang.

## 2. Dokumen dan status

| Dokumen | Modul (`src/modules/`) | Status | Nomor default |
|---|---|---|---|
| Purchase Request (PR / FPPBJ) | `purchaseRequest` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `VENDOR_SELECTED`, `CONVERTED`, `CANCELLED` | `PR/2026/00001` |
| Purchase Order (PO) | `purchaseOrder` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `PARTIAL_RECEIVED`, `RECEIVED`, `CLOSED`, `VOID` | `PO/2026/00001` |
| Penerimaan barang/jasa | `goodsReceipt` | `POSTED`, `VOID` | `GR/2026/00001` |
| Tagihan vendor | `purchaseBill` | `DRAFT`, `VERIFIED`, `PARTIAL_PAID`, `PAID`, `VOID` | `BILL/2026/00001` |
| Payment voucher (bayar tagihan atau uang muka) | `purchasePayment` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PAID`, `REJECTED`, `VOID` | `PV/2026/00001` |
| Retur pembelian (debit note) | `purchaseReturn` | `DRAFT`, `POSTED`, `VOID` | `RET/2026/00001` |

Catatan:

- Format nomor mengikuti **Pengaturan > Format Nomor** bila ada format aktif untuk tipenya (`purchaseRequest`, `purchaseOrder`, `goodsReceipt`, `bill`, `paymentVoucher`, `purchaseReturn`). Bila tidak ada, dipakai `<PREFIX>-<tahun>-<urut 5 digit>`. Penomoran memakai penghitung atomik, jadi pembuatan bersamaan tidak menghasilkan nomor kembar.
- Dokumen yang **ditolak** (`REJECTED`) bisa diedit dan diajukan ulang.
- Status `OVERDUE` tidak disimpan. Tagihan jatuh tempo dicari lewat filter `overdue=true` (status `VERIFIED` atau `PARTIAL_PAID` dengan `dueDate` lewat).

## 3. Alur langkah demi langkah

### 3.1 Purchase Request (PR)

1. **Buat** PR (`DRAFT`): tanggal, tanggal dibutuhkan, departemen, keperluan, mode pengadaan, dan item (produk atau deskripsi, qty, satuan). PR tidak membawa harga. Item harus punya produk **atau** deskripsi (jasa tidak punya produk).
2. **Ajukan** (`PENDING_APPROVAL`). Alur persetujuan PR dipilih saat ini dan disalin ke dokumen ([bagian 4](#4-persetujuan-alur-persetujuan)).
3. **Setujui** (`APPROVED`) atau **tolak** (`REJECTED`, wajib alasan, kembali ke pembuat).
4. Dua mode pengadaan:
   - **`DIRECT`** (tanpa penawaran): PR yang disetujui langsung bisa dijadikan PO. Vendor dipilih saat membuat PO.
   - **`WITH_QUOTATION`** (dengan penawaran): setelah disetujui, isi penawaran vendor (`PUT /quotations`, satu penawaran per vendor, total dihitung dari qty x harga), lalu **pilih vendor** (`VENDOR_SELECTED`). Vendor dan harga PO diambil dari penawaran terpilih.
5. **Batalkan** (`CANCELLED`, wajib alasan) bisa dilakukan sampai PR menjadi PO.
6. Lampiran diunggah lewat `POST /:id/attachments` (maksimal 5 file, 5 MB per file).

Vendor harus kontak bertipe **Supplier**.

### 3.2 Purchase Order (PO)

1. **Buat dari PR** (`POST /purchase-orders` dengan `purchaseRequest`). PR harus `APPROVED` (mode `DIRECT`) atau `VENDOR_SELECTED` (mode `WITH_QUOTATION`). PR berubah menjadi `CONVERTED`.
2. Item PO disalin dari PR atau dari penawaran terpilih. Body wajib memberi harga satuan per item (kecuali harga datang dari penawaran terpilih) dan boleh memberi pajak per item, selain diskon, PPh, dan alamat pengiriman.
3. Total dihitung otomatis ([bagian 5](#5-perhitungan-nominal)). PO boleh diedit selama `DRAFT` atau `REJECTED`.
4. **Ajukan, setujui, tolak** seperti PR. Setelah `APPROVED`, barang bisa diterima.
5. **Tutup** (`CLOSED`): tidak ada lagi penerimaan yang akan datang. **Void** (`VOID`): hanya bila belum ada barang diterima dan belum ada tagihan; PR kembali ke `APPROVED` atau `VENDOR_SELECTED` sehingga bisa dibuatkan PO baru.
6. Status berpindah otomatis ke `PARTIAL_RECEIVED` dan `RECEIVED` mengikuti jumlah yang diterima.

Setiap item PO menyimpan `receivedQty`, `billedQty`, nilai akrual (`accruedAmount`, `accrualClearedAmount`, `clearedQty`).

### 3.3 Penerimaan barang/jasa (Goods Receipt)

1. Dibuat dari PO yang `APPROVED` atau `PARTIAL_RECEIVED` (`POST /goods-receipts`). Per item: `purchaseOrderItem` dan `receivedQty`.
2. Jumlah diterima tidak boleh melebihi sisa PO. Item PO tidak boleh dobel dalam satu penerimaan.
3. Penerimaan langsung `POSTED`. Dalam satu transaksi: `receivedQty` PO bertambah, status PO diperbarui, dan **jurnal akrual dibuat** ([bagian 6.1](#61-penerimaan-barang)).
4. Nilai akrual per item adalah harga PO tanpa pajak dan tanpa diskon, dihitung dari total berjalan sehingga penerimaan bertahap selalu pas dengan nilai PO.
5. Void membalik jurnal akrual dan mengurangi `receivedQty`. Tidak bisa bila barang sudah ditagih, atau PO sudah `CLOSED`/`VOID`.

Penerimaan butuh mapping akun `purchase_unbilled_payable` (Hutang Belum Ditagih). Bila belum punya akun, penerimaan ditolak dengan pesan yang jelas.

### 3.4 Tagihan vendor dan verifikasi AP

1. **Buat** (`DRAFT`) dari PO (`POST /purchase-bills`). Tanpa `items`, sistem menagih semua barang yang sudah diterima dan belum ditagih. Harga dan pajak default mengikuti PO, diskon dan PPh mengikuti PO (diskon nominal dibagi sebanding dengan bagian PO yang ditagih).
2. Jumlah tagihan **tidak boleh melebihi** barang yang sudah diterima dan belum ditagih. Jumlah ini ditahan di PO (`billedQty`) sejak tagihan dibuat dan dikembalikan bila tagihan di-void.
3. **Jatuh tempo** dihitung dari `dueDate` yang diisi, atau dari termin pembayaran (kecuali termin `Custom`), atau termin PO, atau hari default vendor.
4. **Pencocokan tiga arah** (PO, penerimaan, tagihan):
   - Jumlah: sudah dijaga saat tagihan dibuat (tidak boleh melebihi yang diterima).
   - Harga: bila harga satuan tagihan beda dari PO, tagihan membawa `variances` bertipe `PRICE`.
   - Total faktur: bila `vendorInvoiceTotal` diisi dan beda lebih dari Rp1 dari total hitungan sistem, ada variance bertipe `TOTAL`.
5. **Verifikasi** (`POST /:id/verify`) oleh AP: tagihan menjadi `VERIFIED` dan jurnal dibuat ([bagian 6.2](#62-tagihan-diverifikasi)). Bila ada variance, wajib `acknowledgeVariance: true`. Tagihan boleh diedit hanya saat `DRAFT`.
6. Tagihan `VERIFIED` siap dibayar. Sisa hutang ada di `remainingAmount`.

### 3.5 Payment voucher

1. **Buat** (`DRAFT`) untuk tagihan `VERIFIED` atau `PARTIAL_PAID` milik **satu vendor** (`POST /purchase-payments`). Tiap tagihan punya jumlah bayar yang tidak boleh melebihi sisa hutang setelah dikurangi voucher lain yang masih terbuka.
2. Tanggal bayar tidak boleh sebelum tanggal tagihan.
3. **Ajukan**, lalu **setujui** atau **tolak** ([bagian 4](#4-persetujuan-alur-persetujuan)).
4. **Bayar** (`POST /:id/pay`) pada voucher `APPROVED`: jurnal dibuat, kas/bank keluar, dan tagihan menjadi `PARTIAL_PAID` atau `PAID` ([bagian 6.3](#63-pembayaran-voucher)).
5. Akun kas/bank diambil dari `depositAccount` voucher, lalu akun default metode pembayaran, lalu mapping `default_deposit_account`. Biaya admin metode pembayaran dicatat sebagai beban dan ditanggung kas/bank.
6. Void bisa di semua status; pada voucher `PAID` jurnal dibalik dan angka tagihan dikembalikan.

## 4. Persetujuan (Alur Persetujuan)

Siapa yang menyetujui ditentukan di **Pengaturan > Alur Persetujuan** (menu `JP-SETT-AF`), bukan lagi dikodekan per langkah. Mesinnya generik (`src/modules/approval`), siap dipakai fitur lain seperti kas kecil.

### 4.1 Langkah yang bisa diatur

| Kunci langkah | Dokumen | Punya nominal | Menu approval |
|---|---|---|---|
| `PURCHASE_REQUEST` | PR | tidak | `JP-PURCH-APR-PR` |
| `PURCHASE_ORDER` | PO | ya (`finalAmount`) | `JP-PURCH-APR-PO` |
| `PURCHASE_PAYMENT` | Payment voucher dan uang muka | ya (`totalAmount`) | `JP-PURCH-APR-PAY` |

### 4.2 Aturan satu langkah

Satu langkah punya 1 sampai 5 **tingkat berurutan**. Tiap tingkat punya:

- **Role** (satu atau lebih). Super Admin tidak perlu dipilih karena selalu boleh.
- **Mode**:
  - `ANY`: cukup satu role dari tingkat itu yang menyetujui.
  - `ALL`: semua role di tingkat itu harus menyetujui.
- **`minAmount`**: tingkat hanya berlaku untuk dokumen bernilai sekian atau lebih. Tingkat pertama harus 0, dan nilai tingkat berikutnya harus makin besar. Langkah tanpa nominal (PR) hanya boleh 0. Inilah cara membuat tingkat "nominal besar".

### 4.3 Cara dokumen berjalan

```mermaid
flowchart LR
    S["Ajukan"] --> P["Salin tingkat yang berlaku<br/>(sesuai nominal) ke dokumen"]
    P --> L1["Tingkat 1 menunggu"]
    L1 -->|"ANY: 1 role / ALL: semua role"| L2["Tingkat 2 menunggu"]
    L2 --> D["Semua tingkat selesai:<br/>dokumen APPROVED"]
    L1 -->|tolak| R["REJECTED<br/>(riwayat approval dikosongkan)"]
    L2 -->|tolak| R
```

- **Salinan alur (`approvalPlan`)** disimpan di dokumen saat diajukan. Mengubah aturan tidak memengaruhi dokumen yang sedang menunggu.
- Setiap persetujuan mengisi **satu role** yang dimiliki penyetuju dan belum terisi (`approvals[]`: level, role, siapa, kapan, catatan). Orang yang memegang dua role mengisi satu role per persetujuan.
- Menolak di tingkat mana pun mengembalikan dokumen ke pembuatnya dengan alasan.
- Respons dokumen membawa `pendingApprovers` (tingkat yang masih menunggu, role, dan tanda sudah/belum) dan `canDecide` (boleh tidaknya pengguna ini menyetujui atau menolak sekarang) untuk menggerakkan tombol di frontend.
- Bila langkah belum punya approver, pengajuan ditolak dengan pesan untuk mengatur Alur Persetujuan.

### 4.4 Hak otomatis untuk role terpilih

Memilih role pada sebuah langkah **otomatis memberinya** hak `read` + `update` pada menu approval langkah itu dan `read` pada menu `JP-PURCH`, supaya penyetuju bisa membuka dokumen. Hak dicabut bila role dikeluarkan. Detail pentingnya:

- Hak disimpan sebagai `ApprovalGrant` **per site**, terpisah dari permission role. Role bawaan dipakai bersama semua site dan direset oleh migrasi, jadi hak ini ditambahkan saat request (di `jwtVerify`), bukan ditulis ke baris role.
- Hanya hak approval langkah itu yang bisa diberikan, tidak ada hak lain (pengecualian sempit terhadap aturan "tidak boleh memberi hak melebihi hak sendiri", disetujui secara eksplisit).
- Di matriks role (Settings > Roles), hak ini tampil sebagai centang terkunci (`approvalGrants` pada detail role).
- Role yang masih dipakai di Alur Persetujuan tidak bisa dihapus (409).
- Setiap perubahan aturan masuk audit log RBAC (`APPROVAL_RULE_UPDATE`).

### 4.5 Aturan awal (default)

Site yang belum punya aturan mendapat default yang meniru kondisi sebelum fitur ini ada:

| Langkah | Role | Mode |
|---|---|---|
| PR | Building Manager | ANY |
| PO | Chief Finance | ANY |
| Pembayaran | Accountant, Chief Finance | ANY |

Role custom milik site yang sebelumnya memegang menu approval ikut menjadi approver. Bila `purchaseHighValueLimit` di Pengaturan Umum pernah diisi, aturan default PO dan pembayaran mendapat tingkat kedua (Chief Finance) dengan `minAmount` sebesar itu. Field `purchaseHighValueLimit` sekarang hanya bahan seed dan tidak dipakai lagi.

### 4.6 Pemisahan tugas (opsional)

Pengaturan Umum `purchaseSegregationOfDuties` (default **nonaktif**, agar tim kecil bisa bekerja dengan satu akun). Bila diaktifkan:

- Pembuat dokumen tidak boleh menyetujui atau menolaknya.
- Satu orang tidak boleh mengisi dua persetujuan pada dokumen yang sama.
- Pembuat tagihan tidak boleh memverifikasinya, pembuat voucher tidak boleh membayarnya, pembuat retur tidak boleh memostingnya.

Hak role pada tingkat itu tetap diperlukan walau pemisahan tugas nonaktif.

## 5. Perhitungan nominal

Satu fungsi murni (`purchase.calc.js`) menghitung PO dan tagihan:

1. **Jumlah item** = qty x harga. Bila `isPriceIncludeTax`, harga sudah memuat pajak: jumlah dasar = harga / (1 + tarif).
2. **Subtotal** = jumlah semua item (masing-masing sudah dibulatkan, supaya jurnal dari baris selalu seimbang).
3. **Diskon** (persen atau nominal, dari subtotal, tidak boleh melebihi subtotal) **dibagi ke tiap item** sebanding dengan jumlahnya. Sisa pembulatan selalu habis (metode sisa terbesar).
4. **Pajak per item** dihitung dari jumlah setelah diskon (DPP adalah harga setelah diskon).
5. **Total** = subtotal - diskon + pajak.
6. **PPh yang dipotong dari vendor** (persen atau nominal, dihitung dari subtotal setelah diskon, tidak boleh melebihi total).
7. **`finalAmount`** = total - PPh. Inilah hutang ke vendor.

Pembulatan mengikuti **Pengaturan Umum > `decimalPrecision`** (default 2).

PPh punya `withholdingAccount` (akun hutang PPh; default mapping `purchase_withholding_payable`) dan `withholdingTaxCode` (mis. `PPh23`) per dokumen. Tagihan mewarisinya dari PO.

## 6. Jurnal akuntansi

Semua jurnal pembelian punya `sourceType` berawalan `PURCHASE_` dan **tidak bisa di-void dari menu Jurnal**. Pembatalan dilakukan lewat dokumen sumbernya.

### 6.1 Penerimaan barang

Sumber: `PURCHASE_RECEIPT`. Nilai: harga PO tanpa pajak dan diskon.

| Debit | Kredit |
|---|---|
| Beban / persediaan | Hutang Belum Ditagih (`purchase_unbilled_payable`) |

Akun beban atau persediaan:

- Produk berstatus persediaan (`inventoryInfo.isTracked`): akun persediaan produk, lalu mapping `inventory`.
- Lainnya (termasuk jasa): akun pembelian produk (`buyingInfo.purchaseAccount`), lalu mapping `purchase_cogs`.

### 6.2 Tagihan diverifikasi

Sumber: `PURCHASE_BILL`.

| Debit | Kredit |
|---|---|
| Beban / persediaan: biaya tagihan dikurangi akrual (selisih harga, bisa jadi kredit) | Hutang usaha: `finalAmount` |
| Hutang Belum Ditagih: akrual yang dilunasi | Diskon pembelian (`purchase_discount`): diskon item non-persediaan |
| PPN masukan | Hutang PPh (`purchase_withholding_payable` atau akun di dokumen) |

- **Diskon item persediaan** mengurangi harga perolehan persediaan (didebit sebesar jumlah dikurangi diskon). Diskon item lain ditampilkan di akun Diskon Pembelian.
- **PPN masukan**: akun pajak (`Tax.purchaseAccount`), lalu mapping `purchase_tax`.
- **Hutang usaha**: akun AP vendor (`mappingAccount.apAccount`), lalu mapping `accounts_payable`. Akun yang dipakai disimpan di tagihan (`payableAccount`) supaya pembayaran mendebit akun yang sama.
- **Pelunasan akrual** dihitung dari total berjalan: setelah semua barang diterima dan ditagih, akun Hutang Belum Ditagih kembali tepat nol.

### 6.3 Pembayaran voucher

Sumber: `PURCHASE_PAYMENT`.

| Debit | Kredit |
|---|---|
| Hutang usaha (akun tagihan), per akun | Kas / bank: jumlah bayar + biaya admin |
| Beban biaya admin (`admin_fee_expense`), bila ada | |

### 6.4 Uang muka dan pemakaiannya

| Kejadian | Sumber | Debit | Kredit |
|---|---|---|---|
| Uang muka dibayar | `PURCHASE_ADVANCE` | Uang Muka Pembelian (`purchase_advance_payment`) (+ biaya admin) | Kas / bank |
| Uang muka dipakai pada tagihan | `PURCHASE_ADVANCE_APPLICATION` | Hutang usaha | Uang Muka Pembelian |

### 6.5 Retur pembelian

Sumber: `PURCHASE_RETURN`. Jurnal tagihan untuk bagian yang diretur, dibalik: hutang usaha didebit, diskon dan hutang PPh dibalik, beban atau persediaan dan PPN masukan dikredit.

## 7. Retur, uang muka, dan kredit vendor

### 7.1 Retur pembelian

- Dibuat (`DRAFT`) atas tagihan yang sudah diverifikasi (juga yang sudah lunas), per item tagihan dengan qty yang diretur. Jumlah retur kumulatif tidak boleh melebihi yang ditagih.
- Nilai retur dihitung sebanding dari baris tagihan (jumlah, diskon, pajak) dan PPh ikut dikembalikan sebanding dengan nilai neto yang diretur. Hitungan memakai total berjalan, jadi retur bertahap selalu pas dengan tagihan.
- **Posting** membuat jurnal ([6.5](#65-retur-pembelian)). Bagian yang bisa mengurangi tagihan langsung dipotong dari sisa hutang. **Sisanya** (misalnya karena tagihan sudah lunas) menjadi **kredit vendor** yang bisa dipakai di tagihan lain.
- Void mengembalikan semua angka, kecuali bila kreditnya sudah dipakai pada tagihan lain (batalkan alokasinya dulu).

### 7.2 Uang muka

- Uang muka adalah payment voucher dengan `type: ADVANCE`: berisi `amount` dan `purchaseOrder` opsional (PO harus milik vendor yang sama dan sudah disetujui), tanpa tagihan. Alur persetujuan dan pembayarannya sama dengan voucher biasa.
- Setelah dibayar, uang muka berstatus sebagai aset sampai dipakai.

### 7.3 Alokasi kredit ke tagihan

`POST /purchase-bills/:id/credit-applications` memakai kredit vendor untuk mengurangi sisa hutang sebuah tagihan:

- `source: ADVANCE`: memakai uang muka yang sudah `PAID` (ada jurnal pemindahan dari uang muka ke hutang usaha).
- `source: RETURN`: memakai sisa kredit sebuah retur (tanpa jurnal, karena hutang usaha sudah didebit oleh retur).

Kredit hanya bisa dialokasikan ke tagihan vendor yang sama, tidak melebihi sisa hutang, dan tidak sebelum tanggal tagihan. Alokasi bisa dibatalkan (`.../credit-applications/:applicationId/void`). `GET /purchase-bills/vendor-credits?vendor=` menampilkan saldo kredit vendor (uang muka yang belum terpakai dan sisa kredit retur).

### 7.4 Rumus penyelesaian tagihan

```
sisa hutang = finalAmount - (dibayar + retur yang masuk ke tagihan + kredit yang dialokasikan)
status      = PAID bila sisa 0, PARTIAL_PAID bila sudah ada yang terselesaikan, selain itu VERIFIED
```

## 8. Aturan kontrol dan pembatalan (void)

**Periode akuntansi.** Penerimaan (yang menjurnal), verifikasi, pembayaran, posting retur, dan alokasi uang muka ditolak (403) bila tanggalnya jatuh di periode yang dikunci atau ditutup buku. Void pada dokumen yang sudah terjurnal juga dicek terhadap periode. Pembuatan dan pengubahan tagihan dicek lewat middleware `checkPeriodLock`.

**Aturan void per dokumen**

| Dokumen | Boleh void bila | Dampak |
|---|---|---|
| PR | belum jadi PO (`CANCELLED`) | tidak ada |
| PO | belum ada penerimaan dan tagihan | PR kembali ke `APPROVED` atau `VENDOR_SELECTED` |
| Penerimaan | barang belum ditagih, PO belum `CLOSED`/`VOID` | jurnal akrual dibalik, `receivedQty` berkurang |
| Tagihan | `DRAFT` atau `VERIFIED`; belum ada pembayaran, retur, alokasi kredit, atau voucher terbuka | jurnal dibalik, `billedQty` PO dikembalikan, akrual dipulihkan |
| Voucher | semua status (kecuali sudah void). Uang muka yang sudah dipakai tidak bisa | pada `PAID`: jurnal dibalik, angka tagihan dikembalikan |
| Retur | `DRAFT` atau `POSTED` tanpa kredit terpakai | jurnal dibalik, angka tagihan dikembalikan |

**Reservasi pembayaran.** Voucher yang masih terbuka (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`) menahan sebagian sisa hutang tagihan, sehingga dua voucher tidak bisa menjanjikan uang yang sama. Saat dibayar, sisa dicek ulang.

**Konsistensi data.** Dokumen yang menyentuh banyak data (penerimaan, tagihan, voucher, retur, void) dikerjakan dalam satu transaksi Mongoose: bila jurnal gagal, dokumen tidak berubah. Perbandingan quantity memakai toleransi 4 desimal.

## 9. Laporan dan cetak

| Fitur | Endpoint | Keterangan |
|---|---|---|
| Hutang per vendor + umur hutang | `GET /purchase-bills/payables/by-supplier?asOf=&vendor=` | Bucket: belum jatuh tempo, 1-30, 31-60, 61-90, lebih dari 90 hari. Jumlah adalah sisa hutang saat ini, `asOf` menggeser bucket. |
| Ekspor Excel hutang per vendor | `GET /purchase-bills/payables/by-supplier/export` | Menu `JP-PURCH-RPT` |
| Saldo kredit vendor | `GET /purchase-bills/vendor-credits?vendor=` | Uang muka dan kredit retur |
| Cetak PO (PDF) | `GET /purchase-orders/:id/print` | |
| Cetak payment voucher (PDF) | `GET /purchase-payments/:id/print` | |
| Daftar tagihan jatuh tempo | `GET /purchase-bills?overdue=true` | |

## 10. Hak akses (RBAC)

| Menu | Nama | Isi |
|---|---|---|
| `JP-PURCH` | Purchase | PR, PO, penerimaan, tagihan, retur. Hak `delete` = batalkan atau void. |
| `JP-PURCH-PAY` | Pembayaran Pembelian | Voucher, uang muka, alokasi kredit. `create` = buat voucher dan alokasi kredit, `update` = ajukan dan bayar, `delete` = void voucher dan batalkan alokasi. |
| `JP-PURCH-APR-PR` | Persetujuan PR | `read` + `update` (setujui atau tolak) |
| `JP-PURCH-APR-PO` | Persetujuan PO | `read` + `update` |
| `JP-PURCH-APR-PAY` | Persetujuan Pembayaran | `read` + `update` |
| `JP-PURCH-RPT` | Laporan Pembelian | `read` laporan hutang |
| `JP-SETT-AF` | Alur Persetujuan | `read` melihat, `update` mengubah siapa yang menyetujui |

- Menu approval per langkah **diberikan otomatis lewat Alur Persetujuan** ([4.4](#44-hak-otomatis-untuk-role-terpilih)), bukan lewat matriks role.
- Role bawaan: Super Admin dan Accountant memegang `JP-PURCH` penuh. Payable Clerk bisa membuat, melihat, dan mengubah dokumen pembelian tetapi tidak membatalkan. Chief Finance dan Building Manager melihat dokumen pembelian (Chief Finance juga laporan). Siapa yang menyetujui ditentukan aturan di atas.
- Token API (`x-api-token`, dipakai proapps) **tidak** berlaku di route pembelian.

## 11. Pengaturan yang memengaruhi pembelian

**Pemetaan akun** (Pengaturan > Account Mapping). Akun bawaan di-seed per site bila akunnya ada di COA.

| Kunci | Fungsi | Akun awal |
|---|---|---|
| `purchase_cogs` | beban pembelian bila produk tidak punya akun | 5-10000 |
| `inventory` | persediaan bila produk tidak punya akun | 1-10300 |
| `purchase_tax` | PPN masukan | 1-10407 |
| `accounts_payable` | hutang usaha | 2-20000 |
| `purchase_unbilled_payable` | hutang belum ditagih (akrual penerimaan) | 2-10000 |
| `purchase_discount` | diskon pembelian | 5-10003 |
| `purchase_withholding_payable` | hutang PPh dari vendor | 2-50003 (PPh 23) |
| `purchase_advance_payment` | uang muka pembelian | 1-10403 |
| `default_deposit_account` | kas/bank bila voucher tidak menentukan | 1-10001 |
| `admin_fee_expense` | biaya admin metode pembayaran | 8-10002 |

Mapping yang belum punya akun membuat dokumen terkait ditolak dengan pesan yang menyebut nama mapping-nya.

**Pengaturan Umum.** `decimalPrecision`, `purchaseSegregationOfDuties` (default nonaktif), dan `purchaseHighValueLimit` (tidak dipakai lagi, hanya seed aturan default).

**Master data yang dipakai.** Kontak bertipe `Supplier` (termasuk `mappingAccount.apAccount` dan hari termin default), Produk (`buyingInfo`, `inventoryInfo`), Pajak (`purchaseAccount`), Termin pembayaran, dan Metode pembayaran (`defaultAccount`, `adminFee`, `feeAccount`).

## 12. Daftar endpoint

Semua di bawah `/v1` dan butuh login. Kolom terakhir adalah hak yang dicek route. Untuk aksi persetujuan, service juga memeriksa role pada tingkat yang sedang menunggu.

### Purchase Request (`/purchase-requests`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH` create, atau `JP-PURCH` / `JP-PURCH-APR-PR` read |
| GET, PUT | `/:requestId` | read (sama), `JP-PURCH` update |
| POST | `/:requestId/submit` | `JP-PURCH` update |
| POST | `/:requestId/approve`, `/reject` | `JP-PURCH-APR-PR` update |
| PUT | `/:requestId/quotations` | `JP-PURCH` update |
| POST | `/:requestId/select-quotation` | `JP-PURCH` update |
| POST | `/:requestId/cancel` | `JP-PURCH` delete |
| POST | `/:requestId/attachments` | `JP-PURCH` update |

### Purchase Order (`/purchase-orders`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH` create, atau `JP-PURCH` / `JP-PURCH-APR-PO` read |
| GET, PUT | `/:orderId` | read, `JP-PURCH` update |
| GET | `/:orderId/print` | read |
| POST | `/:orderId/submit`, `/close` | `JP-PURCH` update |
| POST | `/:orderId/approve`, `/reject` | `JP-PURCH-APR-PO` update |
| POST | `/:orderId/void` | `JP-PURCH` delete |
| POST | `/:orderId/attachments` | `JP-PURCH` update |

### Penerimaan (`/goods-receipts`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH` create, read |
| GET | `/:receiptId` | `JP-PURCH` read |
| POST | `/:receiptId/void` | `JP-PURCH` delete |
| POST | `/:receiptId/attachments` | `JP-PURCH` update |

### Tagihan vendor (`/purchase-bills`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH` create, read |
| GET | `/vendor-credits` | `JP-PURCH` atau `JP-PURCH-PAY` read |
| GET | `/payables/by-supplier`, `/payables/by-supplier/export` | `JP-PURCH-RPT` read |
| GET, PUT | `/:billId` | `JP-PURCH` read, update |
| POST | `/:billId/verify` | `JP-PURCH` update |
| POST | `/:billId/void` | `JP-PURCH` delete |
| POST | `/:billId/credit-applications` | `JP-PURCH-PAY` create |
| POST | `/:billId/credit-applications/:applicationId/void` | `JP-PURCH-PAY` delete |
| POST | `/:billId/attachments` | `JP-PURCH` update |

### Payment voucher (`/purchase-payments`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH-PAY` create, atau `JP-PURCH-PAY` / `JP-PURCH-APR-PAY` read |
| GET, PUT | `/:paymentId` | read, `JP-PURCH-PAY` update |
| GET | `/:paymentId/print` | read |
| POST | `/:paymentId/submit`, `/pay` | `JP-PURCH-PAY` update |
| POST | `/:paymentId/approve`, `/reject` | `JP-PURCH-APR-PAY` update |
| POST | `/:paymentId/void` | `JP-PURCH-PAY` delete |
| POST | `/:paymentId/attachments` | `JP-PURCH-PAY` update |

### Retur (`/purchase-returns`)

| Method | Path | Hak |
|---|---|---|
| POST, GET | `/` | `JP-PURCH` create, read |
| GET, PUT | `/:returnId` | `JP-PURCH` read, update |
| POST | `/:returnId/post` | `JP-PURCH` update |
| POST | `/:returnId/void` | `JP-PURCH` delete |
| POST | `/:returnId/attachments` | `JP-PURCH` update |

### Alur Persetujuan (`/approval-rules`)

| Method | Path | Hak |
|---|---|---|
| GET | `/` | `JP-SETT-AF` read: aturan per langkah (dibuat otomatis bila belum ada) |
| GET | `/roles` | `JP-SETT-AF` read: role yang bisa dipilih |
| PUT | `/:key` | `JP-SETT-AF` update: ganti tingkat, role, mode, `minAmount` |

Koleksi Postman lengkap dengan contoh body dan skrip tes ada di `postman/purchase.postman_collection.json`.

## 13. Contoh angka dari awal sampai lunas

Misalkan PO 10 unit jasa/barang non-persediaan, harga Rp50.000, diskon 5%, PPN 11%, PPh 2%.

**Hitungan dokumen**

| Komponen | Hitungan | Nilai |
|---|---|---|
| Subtotal | 10 x 50.000 | 500.000 |
| Diskon 5% | 500.000 x 5% | 25.000 |
| Dasar pajak | 500.000 - 25.000 | 475.000 |
| PPN 11% | 475.000 x 11% | 52.250 |
| Total | 500.000 - 25.000 + 52.250 | 527.250 |
| PPh 2% | 475.000 x 2% | 9.500 |
| **`finalAmount` (hutang ke vendor)** | 527.250 - 9.500 | **517.750** |

**Jurnal**

1. **Penerimaan 10 unit**: Dr Beban pembelian 500.000 | Cr Hutang Belum Ditagih 500.000.
2. **Tagihan diverifikasi** (harga sama dengan PO, jadi tidak ada selisih):

   | Debit | | Kredit | |
   |---|---|---|---|
   | Hutang Belum Ditagih | 500.000 | Hutang usaha | 517.750 |
   | PPN masukan | 52.250 | Diskon pembelian | 25.000 |
   | | | Hutang PPh | 9.500 |
   | **Total** | **552.250** | **Total** | **552.250** |

   Beban bersih = 500.000 - 25.000 = 475.000. Akun Hutang Belum Ditagih kembali nol.
3. **Voucher dibayar**: Dr Hutang usaha 517.750 | Cr Bank 517.750 (ditambah biaya admin bila metode pembayarannya punya).

**Retur 2 unit sesudah tagihan**

| Komponen | Hitungan | Nilai |
|---|---|---|
| Jumlah | 500.000 x 2/10 | 100.000 |
| Diskon | 25.000 x 2/10 | 5.000 |
| Pajak | 52.250 x 2/10 | 10.450 |
| Neto | 100.000 - 5.000 | 95.000 |
| PPh kembali | 9.500 x 95.000/475.000 | 1.900 |
| **Nilai retur** | 95.000 + 10.450 - 1.900 | **103.550** |

Jurnal retur: Dr Hutang usaha 103.550, Dr Diskon pembelian 5.000, Dr Hutang PPh 1.900 | Cr Beban pembelian 100.000, Cr PPN masukan 10.450. Bila tagihan sudah lunas, 103.550 menjadi kredit vendor yang bisa dialokasikan ke tagihan lain.

## 14. Deploy, migrasi, dan batasan

**Migrasi yang harus jalan saat deploy** (`npm run migrate`; di luar `NODE_ENV=development` hanya jalan sekali per nilai `MIGRATION_VERSION`, jadi **naikkan versinya**; nilai dibandingkan sebagai string, pakai format sama panjang, misalnya `0.0.09` ke `0.0.10`):

- Menu baru dan hak role bawaan (`JP-PURCH*`, `JP-SETT-AF`).
- Mapping akun baru (`purchase_discount`, `purchase_withholding_payable`).
- `approvalRule.migration`: membuat aturan approval default tiap site beserta haknya, termasuk role custom yang dulu memegang menu approval.
- Petty cash juga memakai engine ini (langkah `PETTY_CASH_COUNT`, `PETTY_CASH_REIMBURSEMENT`, `PETTY_CASH_VOUCHER`, `PETTY_CASH_ADVANCE`, `PETTY_CASH_ADVANCE_VERIFY`); lihat `docs/PETTY_CASH_APPROVAL_FRONTEND.md` dan `pettyCashApprovalDocs.migration`.
- `approvalDocs.migration`: mengonversi dokumen PR/PO/voucher yang sedang menunggu approval dari bentuk lama (`approvalFlow`) ke `approvalPlan`, dengan tahap yang dipertahankan. Aman dijalankan ulang.

Tanpa migrasi, akun Super Admin tidak punya hak menu pembelian di database itu (respons `403 Forbidden Access Role`).

**Batasan yang diketahui**

- Semua PPN pembelian diperlakukan sebagai PPN masukan yang dapat dikreditkan. Tidak ada pilihan per item untuk pajak yang tidak dapat dikreditkan (vendor non-PKP): untuk kasus itu, jangan pilih pajak di PO.
- Persediaan hanya dalam nilai, tanpa buku besar stok atau gudang. Saldo akun persediaan bisa menyimpang dari stok fisik.
- Tidak ada mata uang asing.
- Persetujuan kas kecil belum dipindah ke mesin Alur Persetujuan. Mesinnya sudah generik: cukup mendaftarkan langkahnya di `approval.catalog.js`.
- Belum ada laporan PPh untuk bukti potong (NPWP vendor dan jenis objek pajak belum diambil ke laporan).
- Kredit vendor belum masuk laporan hutang per vendor; saldonya tersedia lewat `vendor-credits`.
- Toleransi harga tagihan terhadap PO adalah 0% (`PRICE_TOLERANCE_PERCENT`), dan toleransi total faktur Rp1 (`TOTAL_TOLERANCE_AMOUNT`), keduanya di `purchaseBill.constant.js`.
- Tes integrasi ke database belum ada: logika murni (perhitungan, jurnal, mesin approval, retur, konversi dokumen lama) diuji unit, sedangkan alur penuh melintasi database perlu diuji di database tes terpisah.

**Lokasi kode**

| Bagian | Path |
|---|---|
| Dokumen pembelian | `src/modules/purchaseRequest`, `purchaseOrder`, `goodsReceipt`, `purchaseBill`, `purchasePayment`, `purchaseReturn` |
| Bersama (hitungan, akun, penomoran, cetak) | `src/modules/purchase` |
| Mesin persetujuan dan pengaturannya | `src/modules/approval` |
| Migrasi | `src/models/migrations/approvalRule.migration.js`, `approvalDocs.migration.js`, `menu.migration.js`, `menuAccessRolePermission.migration.js` |
| Tes unit | `tests/unit/purchase`, `tests/unit/approval` |
