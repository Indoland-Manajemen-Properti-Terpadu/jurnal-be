# Laporan Bug: Alur Penjualan (Penawaran, Pesanan, Faktur, Pembayaran, Retur)

**Cara temuan didapat:** review kode (backend `jurnal-be`, branch `feat/sale-quote`; frontend `AccountingSandbox`, branch `main`). **Belum ada yang direproduksi di browser atau database.** Langkah reproduksi di bawah adalah kondisi pemicu yang diturunkan dari kode.

**Tingkat keyakinan:** Bug 1, 2, 7, 8, 15 dicocokkan ulang dengan baris kode saat laporan ini ditulis. Sisanya berasal dari temuan review sebelumnya (sebagian ditunda sebagai "minor"), nomor baris dan mekanismenya perlu dicek lagi sebelum dipakai sebagai bukti. Bug 3 dan 4 dinyatakan dari tidak adanya pengecekan di jalur retur, bukan dari uji.

**Lingkungan umum:** Node 20, Express + Mongoose, Jest 26 (service tidak teruji Jest karena mongoose tidak termuat), SvelteKit + Svelte 5. Peran uji: admin dengan hak penuh pada menu Penjualan.

**Status perbaikan:** semua bug bertanda ✅ sudah diperbaiki di kode. Bug 13 (⏸) sengaja belum diubah: mengganti pembacaan semua baris dengan `aggregate` berarti memindahkan semua filter daftar ke bentuk agregasi, dan Mongoose tidak mengubah id string menjadi ObjectId di `aggregate`. Itu tidak bisa diverifikasi tanpa database, jadi risikonya lebih besar daripada manfaatnya sekarang. Pembacaan sudah dibatasi ke 3-4 field per baris. Kerjakan bila jumlah dokumen sudah besar.
Tes unit ada untuk Bug 1, 2, 3, 4, 6, 7, 9, 10, 16. Bug 5, 8, 11, 12, 14, 15 hanya diperiksa lewat kode (service tidak teruji Jest). Belum ada yang diverifikasi di browser atau database.

**Verifikasi terhadap MongoDB sementara (replica set satu node, bukan DB dev):** 19 skenario lulus lewat pemanggilan service langsung: faktur dan jurnalnya, penolakan akun kosong, pembayaran sebagian, retur potong tagihan dan kredit (jurnal seimbang), pemakaian dan pembatalan kredit (`creditAppliedAmount` tersimpan, `received` hanya kas), refund dan pembatalannya, hapus draf dan void retur, void faktur dan penyesuaian ditolak saat ada retur, tagihan rutin tidak ganda (termasuk `11/2026` = `2026-11`), jeda kirim ulang penawaran, duplikat penawaran, produk/tag terhapus, dan `billed` tidak turun karena retur. Skrip: `scratchpad/itest/run.js` di sesi ini. Tidak diuji: HTTP, validasi Joi, permission, SMTP dan PDF sungguhan (di-stub), jalur pajak/diskon/PPh pada jurnal retur, `createExternalSalePayment`.

### Bug 17 (lama, bukan dari pekerjaan ini): nomor pembayaran memakai urutan nomor faktur

**Keparahan:** Medium. Urutan nomor faktur bolong dan pembayaran bernomor berformat faktur.
**Lokasi:** `src/modules/salePayment/salePayment.service.js:172` dan pola sama di `createExternalSalePayment`.
**Penyebab:** pembayaran tanpa `transactionNumber` mengambil nomor dari `generateNextNumber(site, 'invoice')`. Terbukti di uji: faktur `INV/00012`, pembayaran `INV/00013`, faktur berikutnya `INV/00014`.
**Belum diperbaiki:** butuh keputusan produk (tipe format nomor khusus pembayaran di Pengaturan Penomoran), bukan sekadar perubahan kode.

**Hasil review independen atas perbaikan ini (semua sudah ditindaklanjuti):**
- Field `recurringKey` dan `creditAppliedAmount` salah masuk ke skema baris faktur, jadi tidak pernah tersimpan (dedupe Tagihan Rutin tidak jalan dan kredit retur terhitung sebagai kas diterima). Sudah dipindah ke skema faktur dan dicek dengan `new Sale({...})`.
- Pecahan kredit retur: akun berbobot 0 tidak lagi mendapat bagian dan tidak ada bagian negatif.
- Pemakaian kredit kini mengkredit akun piutang dari baris tempat kredit ditempatkan, bukan baris pertama.
- Retur baris bernilai 0 tidak lagi ditolak sebagai "tanpa jurnal".
- Jeda kirim ulang diklaim atomik sebelum mengirim, dan dikembalikan bila pengiriman gagal.
- Pengecekan produk terhapus kini hanya untuk dokumen penjualan, supaya perilaku modul pembelian tidak berubah.

**Catatan per perbaikan:**
- Bug 2: pasangan kredit retur dipecah per akun piutang menurut bobot nilai baris, sisa pembulatan di bagian terakhir.
- Bug 5: penyesuaian faktur (API proapps dan persetujuan) ditolak bila faktur punya retur terbit, seperti tambah/hapus baris.
- Bug 6: pengecekan retur terbit diulang di dalam transaksi void faktur.
- Bug 7: kredit retur mengisi baris menurut prioritas pembayaran yang sama dengan pembayaran uang. Denda keterlambatan sengaja tidak dilunasi oleh kredit.
- Bug 9: penerima ditolak server email dijawab 400, selain itu 502.
- Bug 10: jeda 30 detik antar-email per penawaran (429 bila lebih cepat).
- Bug 11: pengecekan produk dan tag pada dokumen penjualan kini mengabaikan data terhapus. Modul pembelian tidak diubah.
- Bug 16: duplikat tagihan rutin dideteksi lewat field `recurringKey` (produk + periode ternormalisasi, termasuk `MM/YYYY` = `YYYY-MM`), bukan teks deskripsi.

**Ringkasan keparahan**

| # | Modul | Judul | Keparahan |
|---|---|---|---|
| 1 ✅ | Faktur | Baris faktur tanpa akun dilewati diam-diam saat jurnal | High |
| 2 ✅ | Retur | Kredit retur dijurnal ke satu akun piutang saja | Medium |
| 3 ✅ | Retur | Tanggal retur boleh sebelum tanggal faktur | Medium |
| 4 ✅ | Retur | Retur atas baris faktur yang tidak punya jurnal | Medium |
| 5 ✅ | Retur | Retur kumulatif setelah penyesuaian faktur | Medium |
| 6 ✅ | Faktur/Retur | Jendela balapan antara void faktur dan terbit retur | Medium |
| 7 ✅ | Pembayaran | Kredit retur dialokasikan tanpa prioritas baris dan denda | Low |
| 8 ✅ | Penawaran | Kirim ulang tidak menyimpan penerima baru | Low |
| 9 ✅ | Penawaran | Kegagalan email dibalas dengan status yang menyesatkan | Low |
| 10 ✅ | Penawaran | Kirim ulang tanpa pembatasan laju | Low |
| 11 ✅ | Penawaran/Pesanan | Tag atau produk yang sudah dihapus lolos validasi | Low |
| 12 ✅ | Penawaran | Duplikat penawaran gagal bila pelanggan atau tag sudah dihapus | Low |
| 13 ⏸ | Ringkasan | KPI memuat semua baris ke memori | Low |
| 14 ✅ | Retur (FE) | Halaman ubah retur tidak ikut berganti saat id berubah | Low |
| 15 ✅ | Faktur (FE) | Tautan faktur mengarah ke halaman publik yang tidak ada | Medium |
| 16 ✅ | Faktur | Tagihan rutin: deteksi duplikat hanya dari teks deskripsi | Low |

---

## Faktur

### Bug 1: Baris faktur tanpa akun dilewati diam-diam saat jurnal

**Keparahan:** High. Faktur terbit dengan status Terkirim tetapi tanpa jurnal piutang dan pendapatan, sehingga laporan keuangan tidak cocok dengan daftar faktur.

**Deskripsi:** `postSaleJournals` (`src/modules/sale/sale.service.js:318`) hanya membuat jurnal bila `accountReceivableId && salesAccountId` ada (baris 331). Bila pemetaan akun `accounts_receivable` atau `sales_revenue` belum diisi dan produk tidak punya akun sendiri, baris itu dilewati tanpa error. Bagian tambahan (diskon, PPh, pajak) divalidasi dan melempar error, tetapi akun utama tidak.

**Langkah reproduksi (turunan dari kode):**
1. Kosongkan pemetaan "Piutang Usaha" di Pengaturan > Pemetaan Akun, dan pastikan produk tanpa akun piutang/pendapatan sendiri.
2. Buat faktur dengan produk itu lalu terbitkan (status SENT).
3. Buka detail faktur dan cek kolom jurnal.

**Yang diharapkan:** penerbitan ditolak dengan pesan akun pemetaan belum diatur, seperti di pembayaran dan retur.
**Yang terjadi:** faktur terbit, tidak ada jurnal. Retur atas faktur itu lalu gagal atau tidak punya jurnal asal (lihat Bug 4).
**Catatan:** pesan "Account mapping Piutang Usaha not configured" yang pernah kamu lihat datang dari jalur pembayaran, bukan dari penerbitan.
**Usulan perbaikan:** tolak penerbitan bila akun salah satu tidak ada, sebelum menyimpan, seperti `resolveSaleTaxAccounts`.

### Bug 15: Tautan faktur mengarah ke halaman publik yang tidak ada (frontend)

**Keparahan:** Medium. Fitur "Buat tautan faktur" menghasilkan URL yang tidak bisa dibuka.

**Deskripsi:** backend membentuk `${appBaseUrl}/invoice/<token>` (`sale.service.js:1896`), dan kartu Dokumen di detail faktur menampilkan `${origin}/invoice/<token>`. Frontend `AccountingSandbox` tidak punya rute `/invoice/[token]` (hanya `(app)` dan `(auth)`).

**Langkah reproduksi:**
1. Buka detail faktur yang sudah terbit.
2. Klik "Buat tautan faktur" lalu salin tautannya.
3. Buka tautan di tab baru.

**Yang diharapkan:** halaman faktur publik terbuka tanpa login.
**Yang terjadi:** halaman tidak ditemukan (404).
**Usulan perbaikan:** buat rute publik yang memanggil `GET /v1/sales/public/:linkToken`, atau sembunyikan kartu Dokumen sampai rute itu ada.

### Bug 16: Tagihan rutin: deteksi duplikat hanya dari teks deskripsi

**Keparahan:** Low.

**Deskripsi:** `alreadyBilled` (`src/modules/sale/saleRecurring.service.js`) mencocokkan baris faktur berdasarkan produk dan deskripsi persis `"<produk> - <periode>"`. Faktur yang deskripsinya diubah, atau periode yang ditulis berbeda ("2026-11" dan "11/2026"), tidak terdeteksi, sehingga pelanggan ditagih dua kali.

**Langkah reproduksi:**
1. Jalankan Tagihan Rutin untuk periode `2026-11` dan pilih pelanggan A.
2. Ubah deskripsi baris draf itu, atau jalankan lagi dengan periode `11/2026`.
3. Jalankan Tagihan Rutin dengan pelanggan A lagi.

**Yang diharapkan:** pelanggan A dilewati.
**Yang terjadi:** draf faktur kedua dibuat.
**Usulan perbaikan:** simpan kunci penagihan (produk, periode ternormalisasi) sebagai field di faktur dan beri indeks.

---

## Pembayaran dan kredit

### Bug 7: Kredit retur dialokasikan tanpa prioritas baris dan denda

**Keparahan:** Low.

**Deskripsi:** pembayaran menempatkan uang berdasarkan `getItemPriority` lalu ke denda keterlambatan (`salePayment.service.js:56`). Pemakaian kredit retur (`allocateCreditToItems`, `saleReturn.credit.js`) mengisi baris berurutan indeks dan tidak menyentuh denda. Faktur yang sama bisa punya alokasi per baris berbeda tergantung dilunasi lewat uang atau kredit.

**Langkah reproduksi:**
1. Buat faktur dengan dua baris berprioritas berbeda dan denda keterlambatan.
2. Bayar sebagian dengan kredit retur, lalu bayar sisanya dengan uang.
3. Bandingkan `items[].paidAmount` dengan pembayaran uang murni dalam jumlah yang sama.

**Yang diharapkan:** alokasi per baris sama.
**Yang terjadi:** urutan alokasi berbeda.
**Usulan perbaikan:** ekspor dan pakai fungsi alokasi pembayaran yang sama.

---

## Retur

### Bug 2: Kredit retur dijurnal ke satu akun piutang saja

**Keparahan:** Medium. Saldo piutang per akun bisa tidak cocok bila faktur memakai beberapa akun piutang.

**Deskripsi:** pasangan jurnal kredit (Dr piutang / Cr `sales_overpayment`) memakai `firstReceivable`, akun piutang baris pertama (`saleReturn.service.js:284`), untuk seluruh jumlah kredit, walau baris faktur memakai akun piutang yang berbeda.

**Langkah reproduksi:**
1. Buat faktur dengan dua produk yang akun piutangnya berbeda, lalu terbitkan dan lunasi.
2. Buat retur atas kedua baris dengan penyelesaian "saldo kredit pelanggan" lalu terbitkan.
3. Buka jurnal retur.

**Yang diharapkan:** Dr piutang dipecah per akun menurut baris.
**Yang terjadi:** seluruh kredit didebet ke akun piutang baris pertama.
**Usulan perbaikan:** bagi jumlah kredit proporsional per akun piutang.

### Bug 3: Tanggal retur boleh sebelum tanggal faktur

**Keparahan:** Medium.

**Deskripsi:** validasi retur hanya mengecek periode akuntansi terbuka. Tanggal retur tidak dibandingkan dengan tanggal faktur (berbeda dengan pemakaian kredit, yang menolaknya).

**Langkah reproduksi:**
1. Buat faktur bertanggal 10 November.
2. Buat retur atas faktur itu bertanggal 1 November dan terbitkan.

**Yang diharapkan:** ditolak dengan pesan tanggal retur tidak boleh sebelum tanggal faktur.
**Yang terjadi:** retur diterbitkan dengan jurnal bertanggal sebelum faktur.
**Usulan perbaikan:** tolak di `createSaleReturn`, `updateSaleReturn`, dan `postSaleReturn`.

### Bug 4: Retur atas baris faktur yang tidak punya jurnal

**Keparahan:** Medium. Akibat langsung dari Bug 1.

**Deskripsi:** jurnal retur adalah kebalikan jurnal faktur per baris. Bila faktur diterbitkan saat pemetaan akun kosong (tanpa jurnal baris), retur membuat jurnal pembalik untuk jurnal yang tidak pernah ada, sehingga pendapatan dan piutang menjadi negatif.

**Langkah reproduksi:** lakukan Bug 1, isi pemetaan akun, lalu buat dan terbitkan retur atas faktur itu.
**Yang diharapkan:** retur ditolak atau memberi peringatan karena faktur tidak punya jurnal.
**Yang terjadi:** jurnal pembalik tetap dibuat.
**Usulan perbaikan:** periksa keberadaan jurnal baris faktur sebelum menerbitkan retur.

### Bug 5: Retur kumulatif setelah penyesuaian faktur

**Keparahan:** Medium.

**Deskripsi:** nilai retur dihitung dari jumlah baris faktur yang berjalan (`proportionalAmount` atas total yang diretur). Bila faktur disesuaikan (adjustment) setelah retur pertama, retur berikutnya dihitung dari nilai baris yang sudah berubah, sehingga total retur kumulatif tidak lagi sama dengan nilai baris awal.

**Langkah reproduksi:**
1. Terbitkan faktur 1 baris, qty 10.
2. Terbitkan retur qty 4, lalu buat penyesuaian pengurangan pada faktur.
3. Terbitkan retur qty 6 (sisanya) dan bandingkan total kedua retur dengan nilai baris.

**Yang diharapkan:** total retur sama dengan nilai baris yang berlaku.
**Yang terjadi:** selisih pembulatan atau nilai yang bergeser.
**Usulan perbaikan:** blokir penyesuaian pada faktur yang sudah punya retur (seperti edit baris), atau simpan nilai asal per baris.

### Bug 6: Jendela balapan antara void faktur dan terbit retur

**Keparahan:** Medium. Peluang kecil tetapi akibatnya jurnal tidak konsisten.

**Deskripsi:** void faktur memeriksa ada tidaknya retur POSTED (`sale.service.js:1120`), lalu membatalkan di transaksi terpisah dari terbitnya retur. Retur yang diterbitkan di sela keduanya lolos.

**Langkah reproduksi:** kirim bersamaan dua permintaan: void faktur X dan terbitkan retur draf atas X.
**Yang diharapkan:** salah satunya ditolak.
**Yang terjadi:** keduanya bisa berhasil.
**Usulan perbaikan:** lakukan pemeriksaan dan pembaruan dalam satu transaksi dengan pembaruan kondisional pada faktur.

### Bug 14: Halaman ubah retur tidak ikut berganti saat id berubah (frontend)

**Keparahan:** Low.

**Deskripsi:** `ReturnForm` di halaman ubah retur tidak di-key dengan id. Berpindah dari satu retur ke retur lain tanpa memuat ulang halaman bisa menampilkan form berisi data retur sebelumnya.

**Langkah reproduksi:** buka ubah retur A, gunakan navigasi riwayat browser ke ubah retur B.
**Yang diharapkan:** form menampilkan data B.
**Yang terjadi:** data A terisi di form B, dan menyimpan bisa menimpa B.
**Usulan perbaikan:** `{#key id}` di sekitar `ReturnForm`.

---

## Penawaran

### Bug 8: Kirim ulang tidak menyimpan penerima baru

**Keparahan:** Low.

**Deskripsi:** `resendSaleQuote` (`saleQuote.service.js:245`) memakai penerima dari permintaan tetapi tidak menyimpannya di `doc.emails`. Dialog berikutnya terisi dari email lama.

**Langkah reproduksi:** kirim ulang penawaran ke email baru, buka dialog Kirim Ulang lagi.
**Yang diharapkan:** email terakhir terisi.
**Yang terjadi:** email lama terisi.

### Bug 9: Kegagalan email dibalas dengan status yang menyesatkan

**Keparahan:** Low.

**Deskripsi:** kegagalan SMTP dibalas dengan status 502. Klien tidak bisa membedakan "server email tidak diatur" (503, ada jalur "tandai terkirim") dari kegagalan sementara.

**Langkah reproduksi:** kirim penawaran dengan SMTP yang menolak koneksi.
**Yang diharapkan:** kode dan pesan yang membedakan penyebab.
**Yang terjadi:** 502 umum.

### Bug 10: Kirim ulang tanpa pembatasan laju

**Keparahan:** Low (penyalahgunaan: spam email ke pelanggan).

**Deskripsi:** endpoint kirim ulang tidak dibatasi per penawaran atau per pengguna.

**Langkah reproduksi:** panggil `POST` kirim ulang beruntun puluhan kali pada penawaran yang sama.
**Yang diharapkan:** dibatasi dengan 429.
**Yang terjadi:** setiap panggilan mengirim email.

### Bug 12: Duplikat penawaran gagal bila pelanggan atau tag sudah dihapus

**Keparahan:** Low.

**Deskripsi:** `copyOf` membaca pelanggan dan tag penawaran sumber tanpa menangani kasus yang sudah dihapus (null).

**Langkah reproduksi:** hapus pelanggan penawaran X, lalu pilih Duplikat pada X.
**Yang diharapkan:** pesan jelas bahwa pelanggan tidak ada.
**Yang terjadi:** error 500 atau penawaran tanpa pelanggan.

---

## Penawaran dan Pesanan

### Bug 11: Tag atau produk yang sudah dihapus lolos validasi

**Keparahan:** Low.

**Deskripsi:** pengecekan jumlah tag dan produk di `assertReferences` (`saleDocument.common.js`) tidak memfilter data yang sudah dihapus lunak, sehingga referensi ke tag atau produk terhapus diterima.

**Langkah reproduksi:** hapus sebuah tag, lalu buat penawaran dengan id tag itu lewat API.
**Yang diharapkan:** ditolak (400).
**Yang terjadi:** diterima.

---

## Ringkasan penjualan

### Bug 13: KPI memuat semua baris ke memori

**Keparahan:** Low sekarang, bisa naik menjadi Medium pada data besar.

**Deskripsi:** ringkasan daftar penawaran dan retur membaca seluruh dokumen site (`SaleReturn.find(base, ...)` di `saleReturn.service.js:166`, setara di penawaran dan pesanan) lalu menghitung di Node. Biaya naik linear mengikuti jumlah dokumen pada setiap muat daftar.

**Langkah reproduksi:** isi ribuan retur lalu ukur waktu muat halaman Retur Penjualan.
**Yang diharapkan:** waktu stabil karena hitungan di database.
**Yang terjadi:** waktu naik seiring jumlah data.
**Usulan perbaikan:** `aggregate` dengan `$group` per status.

---

## Yang belum diuji sama sekali

- Seluruh alur lewat database sungguhan (transaksi, nomor otomatis, jurnal, status faktur setelah pemakaian kredit).
- Tampilan dan interaksi di browser (dialog, menu aksi, kartu detail).
- Pembatalan berantai: refund, pemakaian kredit, lalu pembatalannya, pada periode yang sudah dikunci.
