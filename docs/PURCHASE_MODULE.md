# Modul Pembelian (FPPBJ sampai pembayaran)

Dokumen ini menjelaskan alur pembelian di `jurnal-be` setelah dirombak mengikuti prototipe ProApps (`#pembelian`). Semua nama status, endpoint, menu, dan akun diambil dari kode.

## 1. Alur

```mermaid
flowchart TD
    F["FPPBJ (pemohon)"] --> V{"Verifikasi Accounting"}
    V -->|dikembalikan| F
    V -->|diverifikasi| P["Pengadaan: bidding / vendor tunggal<br/>penawaran, skor, pemenang, harga final"]
    P --> AP{"Approval pengadaan<br/>(Chief Finance, lalu Building Manager)"}
    AP -->|ditolak| P
    AP -->|disetujui| PO["PO / SPK draf dibuat otomatis<br/>termin dipecah per baris"]
    PO --> S["Kirim ke email vendor (PDF)"]
    S --> DP["Payment Request DP / CBD"]
    S -->|withReceipt| R["FPB (barang) / BAPP (jasa)"]
    R -->|BAPP| AB{"Approval BAPP"}
    R --> B["Faktur dari penerimaan"]
    AB --> B
    S -->|tanpa FPB/BAPP| B2["Faktur dari PO/SPK"]
    M["Tagihan non-PO"] --> B3["Faktur tanpa penerimaan"]
    B --> PR["Payment Request pelunasan (bisa > 1 faktur)"]
    B2 --> PR
    B3 --> PR
    DP --> APR{"Approval Payment Request"}
    PR --> APR
    APR --> PV["Payment Voucher (kasir, bisa gabung beberapa PR)"]
    PV --> PAY["Dibayar + jurnal"]
    B --> RT["Retur: potong hutang / kredit vendor / refund"]
```

## 2. Dokumen dan status

Status disimpan dalam bahasa Inggris; setiap respons menyertakan `statusLabel` berbahasa Indonesia.

| Dokumen | Model | Status |
|---|---|---|
| FPPBJ | `PurchaseRequest` | `DRAFT → SUBMITTED (Menunggu verifikasi) → VERIFIED (Menunggu pengadaan) / RETURNED → IN_PROCUREMENT → COMPLETED`, `CANCELLED` |
| Pengadaan | `PurchaseRequest.procurement` | `DRAFT → SUBMITTED → APPROVED / REJECTED` |
| PO / SPK | `PurchaseOrder` | dengan FPB/BAPP: `WAITING_ADVANCE → WAITING_RECEIPT → PARTIAL_RECEIVED (Diterima sebagian / Dikerjakan sebagian) → RECEIVED (Diterima penuh / Selesai dikerjakan) → (MAINTENANCE) → COMPLETED`; tanpa FPB/BAPP: `WAITING_ADVANCE → WAITING_BILL → BILLED → (MAINTENANCE) → COMPLETED`; `WAITING_ADVANCE` hanya untuk PO/SPK ber-DP yang DP-nya belum dibayar; `CLOSED`, `VOID` kapan pun sesuai aturan tutup/batal. Status dihitung otomatis (`deriveOrderStatus`); item SPK punya `items[].status` & `items[].statusLabel` |
| FPB / BAPP | `GoodsReceipt` (`kind` GOODS/SERVICE) | DB `status`: FPB `POSTED`, BAPP `PENDING_APPROVAL → POSTED / REJECTED`, `VOID`. `displayStatus`: `UNBILLED` (Belum difaktur) / `BILLED` (Sudah difaktur) saat `POSTED` |
| Faktur | `PurchaseBill` (`source` RECEIPT/ORDER/MANUAL) | `DRAFT → VERIFIED → PARTIAL_PAID → PAID`, `VOID`; `displayStatus` BELUM/TEMPO/LUNAS |
| Payment Request | `PurchasePaymentRequest` (`kind` DP/SETTLEMENT) | `DRAFT → PENDING_APPROVAL → APPROVED (Menunggu PV) / REJECTED → PROCESSED (Menunggu pembayaran) → PAID`, `CANCELLED` |
| Payment Voucher | `PurchasePayment` | `DRAFT → PAID`, `VOID` |
| Retur | `PurchaseReturn` (`settlement` DEDUCT/CREDIT/REFUND) | `DRAFT → POSTED → VOID` |

Nomor default per bulan: `FPPBJ/2026/11/0001`, `PO/…`, `SPK/…`, `FPB/…`, `BAPP/…`, `FKT/…`, `PP/…` (payment request), `PV/…`, `RB/…`. Format nomor di Pengaturan tetap bisa menggantikannya.

## 3. Aturan per langkah

**FPPBJ.** Semua staff bisa membuat (menu `JP-PURCH-FPPBJ`) dan hanya melihat miliknya. Departemen dipilih dari master Departemen (Pengaturan > Departemen; departemen default dibuat otomatis untuk site baru). Wajib: departemen, keperluan, minimal satu item (barang atau jasa). Accounting (`JP-PURCH-FPPBJ-VER`) memverifikasi atau mengembalikan dengan catatan; mengembalikan hanya untuk FPPBJ yang diajukan (belum diverifikasi), setelah diverifikasi FPPBJ lanjut ke pengadaan.

**Pengadaan** (`src/modules/purchaseRequest/procurement.rules.js`).
- Bidding butuh minimal 3 penawaran lengkap bila nilai di atas Rp10 juta, selain itu 2. Kurang dari itu boleh dengan alasan (`belowMinQuotesReason`).
- Vendor tunggal wajib alasan (`singleReason`); penawarannya otomatis menjadi pemenang.
- Mengganti jalur (`route`) tanpa mengirim `winner` mengosongkan pemenang. Pemilihan pemenang tidak ditolak saat disimpan; aturan minimal penawaran dijaga saat pengadaan diajukan.
- Pemenang satu vendor untuk seluruh permintaan. Pemenang yang bukan termurah wajib alasan (`reason`). Harga final di atas harga penawaran wajib catatan negosiasi.
- Skor penawaran 1–5 per kriteria dengan bobot harga 45, spesifikasi 30, waktu 15, termin 10.
- Harga final (`lines[].finalPrice`) hanya untuk vendor tunggal; pada bidding harga final dikosongkan saat disimpan dan pemenang diputuskan dari harga penawaran. Alasan pemilihan dan catatan negosiasi bidding masuk ke `reason`; bukti negosiasi diunggah dengan `POST /purchase-requests/:id/attachments` (`target: negotiation`, boleh beberapa berkas) dan tampil di `procurement.negotiationAttachments`.
- Diskon penawaran: `discountType` (`nominal` rupiah / `percentage` persen dari subtotal) + `discountValue`; `discountAmount` lama (rupiah) tetap dibaca bila `discountType` tidak dikirim.
- Penawaran menyimpan salinan termin pembayaran (`termSnapshot`) dan `withReceipt` (apakah pakai FPB/BAPP).
- `termOverrides` per penawaran: DP, jumlah termin + persen tiap termin (harus berjumlah 100, hanya termin bertahap), tempo, jumlah periode dan `periodUnit` (termin berulang), retensi. `procurementView.quotes[].termSchedule` (`scheduleOf`) memberi jadwal tiap DP/termin/periode/retensi: persen dari total (jumlahnya tepat 100) dan nominal (jumlahnya tepat total, pembulatan sama dengan baris PO/SPK), plus `advanceAmount`/`advancePercent` (DP) dan `afterAdvanceAmount`/`afterAdvancePercent` (termin + retensi setelah DP).
- **DP + termin progres** (DP sebagian dengan termin bertahap): DP selalu menjadi baris `ADVANCE` tersendiri (faktur DP) dan termin membagi sisanya, jadi total termin + retensi = nilai penawaran - DP. `advanceOutsideInstallments` di master tidak lagi bisa dimatikan untuk kombinasi ini (`isAdvanceBilledApart`), termasuk snapshot lama.
- Detail FPPBJ mengembalikan `procurementView`: total dan skor tiap penawaran, termurah, minimal penawaran, dan `submitErrors`.

**PO / SPK** dibuat otomatis sebagai draf saat approval pengadaan tingkat terakhir, dalam transaksi yang sama (seperti prototipe); FPPBJ langsung `COMPLETED` dan respons approval berisi `purchaseOrders`. "Buat pesanan" (`POST /purchase-requests/:id/procurement/orders`) hanya cadangan untuk pengadaan disetujui yang belum punya pesanan (`GET /purchase-requests?readyForOrder=true`). Tidak ada PO manual tanpa pengadaan. SPK bila semua item jasa. Baris dipecah menurut termin (`paymentTerm.schedule.js`): sekali tagih (`FULL`), termin (`TERM`), berkala (`PERIOD` dengan tanggal periode), retensi (`RETENTION`, ditagih setelah masa pemeliharaan), dan uang muka di luar termin (`ADVANCE`). Ongkos kirim menjadi baris `billOnly` ke akun `purchase_shipping`. PO draf hanya bisa diubah tanggal, gudang, alamat, dan catatan; harga mengikuti pengadaan. Void PO mengembalikan FPPBJ ke pengadaan (draf).

**PDF dokumen pembelian** (`GET /:id/print` pada `/purchase-orders`, `/purchase-requests`, `/goods-receipts`, `/purchase-bills`) memakai satu tata letak (`purchase/purchase.pdfLayout.js`), nomor halaman di footer setiap halaman. FPPBJ tanpa harga, dengan gudang tujuan; FPB berisi qty dipesan/diterima/ditolak; BAPP berisi nilai lingkup pekerjaan dan status persetujuan; faktur berisi dokumen sumber per baris, potongan retur/uang muka, Payment Request, dan sisa hutang. FPPBJ hanya bisa dicetak pemohonnya kecuali punya hak lihat semua.

**PDF PO/SPK** (`GET /purchase-orders/:id/print`, `purchaseOrder.pdf.js`) mengikuti cetakan prototipe: identitas perusahaan dari Pengaturan > Profil Perusahaan (`/settings/company-profile`, menu `JP-SETT-COMPANY`: nama, alamat, kota, NPWP, telepon, logo; logo menggantikan kotak inisial), tanggal, termin, no. permintaan, vendor, gudang tujuan (PO) atau lingkup pekerjaan (SPK), baris, terbilang, ketentuan, tanda tangan (pembuat, peran approver terakhir pengadaan, PIC vendor), dan nomor halaman.

**Pesan ulang PO/SPK** membuat pesanan dari PO/SPK selesai yang memakai tagihan sekali bayar, dengan vendor, gudang, dan termin dari sumber. Pengajuan masuk ke langkah `PURCHASE_REORDER` di Pengaturan → Alur Persetujuan dan baru dapat diproses setelah semua persetujuan yang berlaku selesai. Lihat [kontrak API dan handoff frontend](PURCHASE_REORDER_FRONTEND.md).

**Kirim ke vendor** (`POST /purchase-orders/:id/send`) bersifat opsional dan tidak mengubah status (hanya mencatat `sentAt`, `sentBy`, `sentTo`, `sentNote`); boleh dikirim ulang. Ditolak 400 bila status sudah `RECEIVED` (diterima penuh), `BILLED` (ditagih penuh), `MAINTENANCE`, `COMPLETED`, `CLOSED`, atau `VOID`. `{ sendEmail: false, note? }` hanya mencatat bahwa PDF dikirim dengan cara lain. `{ sendEmail: true (default), to?, cc?, note? }` mengirim email berisi PDF PO/SPK ke email vendor di Kontak (atau alamat `to`) dengan CC dan pesan opsional, lalu mencatat pengirimannya; bila email vendor kosong, SMTP belum diatur, atau email gagal, tidak ada yang dicatat dan respons menjelaskan sebabnya. `sentByEmail` di PO menunjukkan cara mana yang dipakai. PO/SPK bisa diubah (tanggal, gudang, memo) selama masih `WAITING_*`.

**DP PO/SPK** (`purchaseOrder.advance.js`, `advanceState` di list dan detail PO/SPK). PO/SPK yang punya DP tidak bisa dibuatkan FPB/BAPP sebelum DP dibayar (400 dengan langkah yang kurang).
- `mode: BILL` (DP + termin progres): DP ditagih lewat faktur dari PO/SPK (sumber `ORDER`, baris `ADVANCE`), lalu Payment Request pelunasan faktur itu dan PV. Lunas = semua baris DP sudah difaktur dan fakturnya `PAID`. Payment Request DP untuk PO/SPK ini ditolak.
- `mode: REQUEST` (CBD, DP sekali tagih, DP berkala): tetap lewat Payment Request DP; lunas = PR DP yang `PAID` mencapai DP PO/SPK.
- `advanceState`: `amount`, `paidAmount`, `billed`, `paid`, `postedAmount` / `recognizedAmount` / `heldAmount` (faktur DP di Uang Muka Pembelian, yang sudah dibebankan lewat FPB/BAPP, dan sisanya), `step`/`stepLabel` (langkah berikutnya), `requestKind` (jenis payment request yang membayar DP: `SETTLEMENT` untuk faktur DP, `DP` untuk CBD/DP sekali tagih/berkala; payment request `DP` untuk PO/SPK ber-faktur DP ditolak 400), `canCreateBill` (tombol "Catat faktur DP"), `receiptAllowed`, `receiptBlockReason`, dan ringkasan `bills`, `paymentRequests`, `paymentVouchers` DP.

**Penerimaan.** Hanya untuk PO/SPK yang sudah dikirim, `withReceipt = true`, dan DP-nya (bila ada) sudah dibayar. FPB langsung terjurnal. `POST /goods-receipts` menerima JSON atau multipart (`attachments` maks 5 file, `items` sebagai string JSON); BAPP tanpa berkas ditolak 400. BAPP menunggu approval (`PURCHASE_RECEIPT_SERVICE`) dengan qty yang ditahan di PO (`pendingQty`) dan baru terjurnal setelah approval terakhir. Qty ditolak dicatat, tidak diakrualkan.

**Faktur** (`purchaseBill.sources.js`). Satu faktur satu vendor.
- `RECEIPT`: dari satu atau beberapa FPB/BAPP vendor yang sama dengan termin yang sama; boleh ditambah baris `billOnly` PO-nya.
- `ORDER`: dari PO/SPK `withReceipt = false` (pencocokan 2 arah).
- `MANUAL`: tanpa PO (listrik, sewa); baris berisi produk atau akun; respons `noMatch: true`.
- `GET /purchase-bills/sources?source=ORDER&purchaseOrder=` (tombol "Catat faktur DP"): PO/SPK itu paling atas dengan `selected: true`, ditambah PO/SPK lain dengan vendor dan termin yang sama; `hasAdvance` menandai PO/SPK yang masih punya baris DP terbuka.
- `GET /purchase-bills/sources?source=RECEIPT|ORDER&vendor=` mengembalikan dokumen yang siap difaktur beserta sisa qty, kunci termin, termin terstruktur (`term`: nama, keterangan, `dueDays`, `dueBasis`, `hasDueTerm`, `dueText`) dan `dueDate` (hanya bila termin dihitung dari tanggal penerimaan; selain itu `null` dan dihitung dari tanggal faktur).
- Jatuh tempo dari termin (dari tanggal penerimaan terakhir atau tanggal faktur), atau hari termin kontak.
- Qty sebagian: kirim `items: [{ goodsReceipt, goodsReceiptItem, quantity }]` (atau `purchaseOrder` + `purchaseOrderItem`) alih-alih daftar `goodsReceipts`/`purchaseOrders`; batas atas sisa yang belum difaktur.
- `POST /purchase-bills/preview` (body sama dengan create) mengembalikan angka faktur (DPP `taxBase`, PPN, total, PPh, `finalAmount`, `dueDate`, `variances`) tanpa menyimpan. Uang muka yang dipotong saat verifikasi tidak termasuk.
- Faktur dari PO/SPK atau FPB/BAPP memakai harga, pajak item, diskon, ongkir, dan termin PO/SPK; nilai yang dikirim klien untuk mengubahnya diabaikan. `vendorInvoiceTotal` hanya pembanding. Bila berbeda dari total PO/SPK pada presisi site, simpan faktur ditolak 409; ajukan perubahan harga PO/SPK dan tunggu persetujuan. Lihat [handoff perubahan harga untuk frontend](HANDOFF_FRONTEND_PERUBAHAN_HARGA_PO_SPK_2026-11-27.md).
- Lampiran punya jenis (`kind`): `VENDOR_INVOICE` dan `TAX_INVOICE` satu berkas aktif per jenis (unggahan baru menggantikan), `OTHER` ditambahkan. Keduanya opsional untuk verifikasi.
- `post: true` membuat sekaligus memverifikasi.

**Payment Request.** DP/CBD atas PO yang termin-nya punya uang muka (maksimal sisa DP PO), atau pelunasan satu atau lebih faktur vendor yang sama (maksimal sisa faktur dikurangi payment request lain yang masih berjalan). Approval `PURCHASE_PAYMENT`. Untuk DP, `POST /v1/purchase-payment-requests` menerima `multipart/form-data`: field teks `kind=DP`, `transactionDate`, `purchaseOrder`, serta `amount`, `dueDate`, `advanceAccount`, dan `memo` bila diperlukan; file invoice proforma memakai field `attachments` (1–5 file, maksimal 5 MB per file). Respons 201 mengembalikan PR draf beserta lampirannya. Pembuatan dan penyimpanan lampiran memakai satu transaksi DB; jika gagal, file yang diunggah dibersihkan. Request JSON lama tetap tersedia, dan lampiran PR yang sudah ada dapat ditambah melalui `POST /v1/purchase-payment-requests/:requestId/attachments`.

**Payment Voucher.** Kasir menerbitkan dari payment request yang disetujui (vendor sama, bisa digabung), lalu mencatat pembayaran beserta referensi transfer dan bukti bayar.

**Retur.** Dari faktur terverifikasi. `DEDUCT` memotong sisa faktur (kelebihannya jadi kredit), `CREDIT` seluruhnya menjadi kredit vendor, `REFUND` menjadi kredit sampai refund dicatat (`POST /purchase-returns/:id/refund`).

**Field wajib** (`src/modules/purchase/purchase.required.js`, mengikuti form prototipe). Draf boleh disimpan belum lengkap; langkah yang memajukan dokumen menolak dengan 400 dan `data: [{ field, message }]`. Berkas dapat diunggah setelah dokumen tersimpan (`POST /:id/attachments`), kecuali PR DP yang juga mendukung unggah proforma saat dibuat. Tanggal tidak boleh setelah hari ini (WIB).

| Langkah | Yang dicek |
|---|---|
| Ajukan FPPBJ | departemen, keperluan, gudang tujuan (barang), tanggal dibutuhkan (tidak sebelum tanggal permintaan), tanggal IOM tidak setelah tanggal permintaan |
| Ajukan pengadaan | tiap penawaran: no. penawaran, berlaku s/d, estimasi hari, syarat pembayaran, berkas penawaran, harga > 0 dan spesifikasi untuk semua item |
| Catat FPB / BAPP | no. surat jalan / no. BAPP; BAPP juga berkas BAPP bertanda tangan (multipart `attachments` saat create) |
| Setujui / ajukan ulang BAPP | berkas BAPP bertanda tangan (tetap dicek) |
| Verifikasi faktur | no. invoice vendor, berkas invoice vendor, berkas faktur pajak (ber-PPN) (`purchaseBill.verification.js`); baris faktur tanpa PO harga > 0 (saat simpan) |
| Ajukan Payment Request DP | berkas invoice proforma |
| Terbitkan PV | rekening bank vendor di Kontak |
| Bayar PV | no. referensi transfer, berkas bukti transfer, tanggal bayar tidak sebelum tanggal PV |

## 4. Jurnal

Semua lewat `journalService.createJournalTransaction`; periode dicek dengan `common.assertPeriodOpen`.

| Kejadian | Jurnal | `sourceType` |
|---|---|---|
| FPB / BAPP disetujui | Dr beban/persediaan, Cr Hutang Belum Ditagih (`purchase_unbilled_payable`); bila PO/SPK punya faktur DP: + Dr beban/persediaan, Cr Uang Muka Pembelian sebesar bagian DP penerimaan ini | `PURCHASE_RECEIPT` |
| Faktur DP diverifikasi (baris `ADVANCE`) | Dr Uang Muka Pembelian (`purchase_advance_payment`), Dr PPN Masukan; Cr Hutang Usaha | `PURCHASE_BILL` |
| Faktur diverifikasi | Dr beban/persediaan (selisih dari akrual), Dr Hutang Belum Ditagih, Dr PPN Masukan; Cr Hutang Usaha, Cr Diskon, Cr Hutang PPh | `PURCHASE_BILL` |
| Uang muka dipotong (otomatis saat verifikasi) | Dr Hutang Usaha, Cr Uang Muka Pembelian | `PURCHASE_ADVANCE_APPLICATION` |
| PV dibayar | Dr Uang Muka (DP) / Dr Hutang Usaha (pelunasan), Dr biaya admin; Cr Kas/Bank | `PURCHASE_ADVANCE` (semua DP) / `PURCHASE_PAYMENT` |
| Retur diposting | jurnal faktur bagian yang diretur, dibalik | `PURCHASE_RETURN` |
| Refund retur | Dr Kas/Bank, Cr Hutang Usaha | `PURCHASE_RETURN_REFUND` |

**Info jurnal di detail.** Respons detail FPB/BAPP, faktur, dan PV berisi `journals[]` (`purchase.journals.js`): `{ id, role, label, transactionNumber, transactionDate, status, statusLabel, reversedBy, lines: [{ accountNumber, accountName, description, debit, credit }], totalDebit, totalCredit }`. `role`: `RECEIPT` (akrual FPB/BAPP), `BILL` (verifikasi faktur), `ADVANCE` (potongan uang muka), `PAYMENT` (PV dibayar), `REVERSAL` (jurnal balik setelah dokumen dibatalkan). Angka mengikuti presisi desimal site.

**Faktur DP** (baris `ADVANCE` dari PO/SPK) adalah uang muka: saat diverifikasi didebit ke Uang Muka Pembelian (diskonnya mengurangi uang muka), dicatat di PO/SPK sebagai `advancePostedAmount`, dan disimpan per baris faktur (`advanceCost`). Setiap FPB/BAPP memindahkan bagiannya ke beban/persediaan (`advanceToRecognize`: DP x nilai diterima / nilai baris yang diterima; penerimaan yang melengkapi PO/SPK mengambil sisanya), dicatat di `advanceRecognizedAmount` PO/SPK dan `items[].advanceAmount` penerimaan; untuk barang persediaan bagian itu ikut menjadi nilai stok. Void FPB/BAPP mengembalikan bagiannya ke uang muka. Void faktur DP ditolak bila uang mukanya sudah dibebankan lewat FPB/BAPP; baris DP tidak bisa diretur. Tidak ada potongan uang muka di faktur termin karena DP tidak lewat Payment Request DP.

Potongan DP per faktur (hanya DP lewat Payment Request DP): bagian faktur terhadap total PO dikali DP yang dibayar (`advanceToApply`), tidak melebihi sisa DP. Bila DP ditagih di luar termin (`advanceOutsideInstallments`), DP hanya memotong faktur yang memuat baris `ADVANCE`.

## 5. Hak akses (RBAC) dan Alur Persetujuan

| Menu | menuId | Isi |
|---|---|---|
| Pembelian | `JP-PURCH` | pengadaan, PO/SPK, faktur |
| Permintaan Pembelian | `JP-PURCH-FPPBJ` | FPPBJ milik sendiri (semua role default) |
| Verifikasi Permintaan | `JP-PURCH-FPPBJ-VER` | verifikasi/kembalikan, lihat semua FPPBJ |
| Penerimaan Barang/Jasa | `JP-PURCH-RCV` | FPB, BAPP |
| Retur Pembelian | `JP-PURCH-RET` | retur dan refund |
| Payment Request | `JP-PURCH-PAYREQ` | DP dan pelunasan |
| Payment Voucher | `JP-PURCH-PAY` | kasir; juga alokasi kredit vendor |
| Persetujuan Pengadaan / BAPP / Payment Request | `JP-PURCH-APR-PROC` / `-APR-BAPP` / `-APR-PAY` | diberikan lewat Alur Persetujuan |
| Laporan Pembelian | `JP-PURCH-RPT` | hutang per vendor, ringkasan hutang |
| Departemen | `JP-SETT-DEPT` | master departemen |

Langkah approval (`approval.catalog.js`): `PURCHASE_PROCUREMENT`, `PURCHASE_RECEIPT_SERVICE`, `PURCHASE_PAYMENT`, default Chief Finance lalu Building Manager. Larangan menyetujui dokumen sendiri mengikuti `purchaseSegregationOfDuties`.

Role default: Accountant dan Payable Clerk (Accounting), Warehousing (Gudang/PIC jasa), Banker (kasir), Building Manager dan Chief Finance (approver); semua role mendapat menu FPPBJ.

## 6. Ringkasan dan laporan

- `GET /purchase-dashboard/summary` mengembalikan `precision`, lima tahap `flow`, `procurement` (termasuk `unassigned` dan `pastRequiredDate`), `readyToPay` (Payment Request yang disetujui dan menunggu PV), `actions` (total, terlambat, jumlah menurut tingkat keterlambatan, tindakan terlambat paling lama), dan `unbilledReceipts.count`. Tahap menunggu faktur mencakup FPB/BAPP yang sudah diposting dengan kuantitas belum tercakup faktur terverifikasi serta pesanan yang dapat difaktur langsung. Faktur dengan Payment Request pelunasan yang masih terbuka keluar dari tahap faktur belum diajukan.
- Hak baca `JP-PURCH-RPT` menambahkan `unbilledReceipts.amount` (nilai akrual proporsional dari kuantitas yang belum difaktur), `payables` (total, umur, kelompok jatuh tempo, dan sampai lima vendor dengan sisa terbesar), `vendorCredits` (sisa DP dari Payment Request, kredit retur, dan refund dalam proses), `purchaseMonth` (DPP faktur terverifikasi menurut tanggal faktur, tanpa baris DP atau pelepasan retensi), serta `retention`. Kelompok `dueWithin7Days` mencakup hari ini sampai tujuh hari ke depan. Pembanding bulan lalu berakhir pada tanggal yang sama atau hari terakhir bulan itu.
- `GET /purchase-dashboard/actions`: "Perlu tindakan" sesuai hak pengguna, dengan batas wajar per langkah (`SLA_DAYS` di `purchaseDashboard.logic.js`); yang terlambat di atas. Query opsional `targetType` menyaring berdasarkan `target.type` (`purchaseRequest`, `purchaseOrder`, `goodsReceipt`, `purchaseBill`, `expense`, `paymentRequest`, `purchasePayment`, `purchaseReturn`). Tanpa query, semua tindakan pembelian dikembalikan. Tindakan biaya yang masuk antrean Pembelian hanya biaya sudah dibukukan yang perlu diajukan pembayarannya; verifikasi dan persetujuan biaya berada di antrean Biaya. Setiap pasangan `target.type` + `target.id` muncul paling banyak sekali: tindakan terlambat diprioritaskan, lalu tenggat terdekat. Tindakan lain untuk dokumen yang sama muncul setelah tindakan terpilih selesai. `items`, `total`, `late`, `bySeverity`, dan `oldest` dihitung dari daftar yang telah disaring dan dibatasi satu tindakan per dokumen; `purchaseReturn` dapat mengembalikan daftar kosong.
- `GET /purchase-bills/payables/by-supplier` (+ `/export`) menggunakan saldo faktur terverifikasi yang masih terbuka. JSON menyertakan `rows` per vendor, `totals`, dan `invoices` yang diurutkan dari jatuh tempo terdekat. Setiap rincian faktur memuat `id`, `transactionNumber`, `vendorInvoiceNumber`, `vendor`, `dueDate`, `status`, `daysOverdue`, `agingBucket`, dan `remainingAmount`. Filter opsional `vendor` berlaku untuk baris, total, dan rincian. `asOf` mengubah umur saldo berjalan berdasarkan tanggal Jakarta. Saldo historis tidak dihitung ulang.

### Ringkasan daftar

Kelima daftar mengembalikan `data.summary` untuk kartu. `data.totalResults` tetap menghitung hasil tabel setelah pencarian dan filter status. Ringkasan mengikuti site, visibilitas pemohon, dan filter cakupan yang tersedia seperti vendor, tanggal, jenis dokumen, rute pengadaan, serta referensi dokumen. Pencarian, status, filter tindakan seperti `ready` atau `billable`, sorting, dan paginasi hanya berlaku pada tabel.

| Endpoint | Field `summary` dan definisi |
| --- | --- |
| `GET /purchase-requests` | `total`, `waitingVerification` (`SUBMITTED`), `waitingProcurement` (`VERIFIED`), `inProcurement` (`IN_PROCUREMENT`) |
| `GET /purchase-orders` | `total`, `waitingReceipt` (`WAITING_RECEIPT`), `partiallyReceived` (`PARTIAL_RECEIVED`), `completed` (`COMPLETED`) |
| `GET /goods-receipts` | `total`, `pendingApproval` (`PENDING_APPROVAL`), `unbilled` (`UNBILLED`), `billed` (`BILLED`). Status faktur mengikuti kuantitas terverifikasi. |
| `GET /purchase-bills` | `total`, `unpaid` (faktur terverifikasi dengan sisa positif), `overdue` (bagian dari `unpaid` dengan jatuh tempo sebelum hari ini di Jakarta), `remainingPayable` (jumlah sisa seluruh `unpaid`). Gunakan `data.precision` untuk format uang. |
| `GET /purchase-payment-requests` | `total`, `pendingApproval` (`PENDING_APPROVAL`), `waitingVoucher` (`APPROVED`), `waitingPayment` (`PROCESSED`) |

## 7. Data pendukung di respons

- Referensi dokumen terkait selalu disertakan sebagai `{ id, transactionNumber, status, ... }`: `purchaseOrderRefs` (FPPBJ, faktur), `purchaseRequestRef` (PO), `purchaseOrderRef` dan `billRefs` (penerimaan), `goodsReceiptRefs`, `paymentRequestRefs`, `returnRefs` (faktur), `purchaseOrderRef`, `itemRefs`, `paymentVoucherRef` (payment request), `itemRefs` (PV), `billRef` (retur).
- FPPBJ: `requesterInfo` / `verifiedByInfo` / `returnedByInfo` / `rejectedByInfo` (penolak pengadaan) `{ id, name, email, title }` (title = nama role), `readyForOrder`; `procurementView.biddingNumber`, `quotes[].vendorHistory { orders, lastOrderDate }`, `approvalPreview` (tingkat approver untuk nilai saat ini), `rejectedWinners[].rejectedByInfo`.
- PO: `payableAmount` (hutang ke vendor), `billedAmount`, `advance { amount, requested, paid, used, available }`.
- Faktur: `heldAmount` (sudah diajukan di payment request berjalan) dan `requestableAmount`. Sumber faktur (`/purchase-bills/sources`) menyertakan harga, pajak (`taxRate`), diskon per unit, dan untuk sumber penerimaan juga `orderLines` (baris tambahan PO seperti ongkir).
- Filter faktur `displayStatus` berlaku untuk semua nilai (DRAFT/UNPAID/OVERDUE/PAID/VOID); retur menerima `startDate`/`endDate`.
- PV: `adminFee` bisa diisi saat bayar (default dari metode pembayaran). Biaya ini tidak dimasukkan ke PR; jurnal saat bayar mendebit akun `admin_fee_expense` dari Pemetaan Akun dan mengkredit rekening sumber sebesar pembayaran vendor ditambah biaya admin.
- Penerimaan dan retur menerima `warehouse` (penerimaan default ke gudang PO). FPB menambah stok produk berstok di gudang itu, dan void FPB membaliknya (modul stok, PRO-102).

## 8. Endpoint

| Route | Aksi |
|---|---|
| `/departments` | CRUD |
| `/purchase-requests` | CRUD (cari nomor/keperluan/item; `readyForOrder`), `print` (PDF FPPBJ), `submit`, `verify`, `return`, `cancel`, `attachments` (`target` request/iom/quote); `PUT /:id/procurement`, `POST /:id/procurement/{submit,approve,reject,orders}` |
| `/purchase-orders` | list, detail, `PUT` (draf), `send`, `close`, `void`, `print`, `attachments` |
| `/goods-receipts` | create, list (`billable`), detail, `print` (PDF FPB/BAPP), `approve`, `reject`, `resubmit`, `void`, `attachments` |
| `/purchase-bills` | create, `preview`, `sources`, list, detail, `print` (PDF faktur), `PUT` (draf), `verify`, `void`, `attachments`, `vendor-credits`, `credit-applications`, `payables/by-supplier` |
| `/purchase-payment-requests` | CRUD, `submit`, `approve`, `reject`, `cancel`, `attachments` |
| `/purchase-payments` | create dari payment request, list, detail, `PUT` (belum dibayar), `pay`, `void`, `print`, `attachments` |
| `/purchase-returns` | CRUD, `post`, `refund`, `void`, `attachments` |
| `/purchase-dashboard` | `summary`, `actions`, `chain?type=&id=` (alur dokumen), `config` (presisi, pemisahan tugas) |

Contoh request lengkap ada di `postman/purchase.postman_collection.json`.

## 9. Data lama dan rilis

Data pembelian sebelum rombakan adalah data uji. Bersihkan dengan:

```bash
npm run purchase:reset            # dry run
npm run purchase:reset -- --apply # hapus dokumen pembelian, jurnalnya, counter nomor, dan aturan approval pembelian
```

Backend dan frontend dirilis bersamaan: endpoint lama (approval PR/PO, buat PO manual, submit/approve voucher, penawaran di PR) sudah dihapus.

## 10. Batasan

- Satu pemenang per pengadaan; PO dibuat satu per pengadaan.
- Kontrol harga terhadap harga pembelian terakhir belum diterapkan.
