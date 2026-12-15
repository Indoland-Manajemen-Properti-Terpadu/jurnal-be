# Handoff FE — PRO-158: Umur Piutang dan Umur Hutang

Diperbarui: 15 Desember 2026 (review Raga). Tiket: https://proapps1.atlassian.net/browse/PRO-158.
Backend disiapkan pada branch utama `main-backend`. Implementasi ini adalah kontrak BE dan export server; pemasangan halaman FE serta UAT deployment tetap dikerjakan oleh pemilik masing-masing FE.

## Dua penerima yang berbeda

| Penerima | Aplikasi | Pekerjaan integrasi |
| --- | --- | --- |
| Pemilik FE pribadi | Repo lokal `/Users/user/Projects/Indoland/accounting`, Svelte | Tambahkan halaman laporan dan API client sesuai pola Svelte lokal; jangan menganggap path React prototipe tersedia di sini. |
| Rizky Dwi Santoso | FE production yang dikelola Rizky | Integrasikan kontrak yang sama ke FE production; gunakan prototipe lampiran tiket sebagai acuan UX, sesuaikan struktur repo production. |

File FE lokal yang relevan dari inspeksi: `src/lib/stores/permissions.ts`, `src/lib/components/layout/Sidebar.svelte`, `src/routes/(app)/reports/balance-sheet/+page.svelte`, dan `src/routes/(app)/purchase/reports/payables/+page.svelte`. FE pribadi sudah diimplementasikan lokal dan diperbaiki pada review ini; belum dipush. FE production tetap dikelola Rizky. Path `src/pages/LaporanKeuangan/AgingReport.jsx` dan `src/lib/aging.js` pada PDF adalah acuan prototipe React, bukan bukti struktur FE production.

## Endpoint

Base path `/v1/reports`:

| Laporan | GET JSON | Permission read |
| --- | --- | --- |
| Umur Piutang | `/receivable-aging` | `JP-GL-AR-AGING` |
| Umur Hutang | `/payable-aging` | `JP-GL-AP-AGING` |

Tambahkan suffix `/export/pdf`, `/export/xlsx`, `/export/csv`, atau `/print` pada masing-masing endpoint. Download memakai `Content-Disposition: attachment`; print mengembalikan PDF inline. Ambil sebagai blob dengan bearer yang sama; `window.open` tanpa bearer tidak cukup. Backend menyediakan PDF A4 landscape (ringkasan dan lampiran per faktur), Excel dua sheet, CSV datar per faktur.

Auth dan site mengikuti user login. Token `x-api-token` eksternal tidak diperluas. Untuk kedua FE, batasi menu, halaman, fetch dan tombol dengan `$can(menuId, 'read')` atau ekuivalen permission store production. Hak baru sudah ada di katalog Roles dengan deskripsi bahasa Indonesia. Default: Super Admin dan Accountant kedua laporan, Receivable Clerk piutang, Payable Clerk hutang, Chief Finance kedua laporan. Role custom perlu diberi read oleh admin. Jalankan seed/migrasi menu melalui alur deployment biasa, lalu refresh permissions/login; jangan menambah bypass permission.

Query (semua opsional):

| Parameter | Nilai |
| --- | --- |
| `asOf` | `YYYY-MM-DD`, default hari ini Asia/Jakarta, tidak boleh masa depan |
| `groupBy` | `party` (default), `invoice`, `unit` (piutang saja) |
| `search` | Pencarian literal nama/kode kontak atau nomor faktur, maksimal 200 karakter |
| `partyId` | ID kontak untuk menyaring pelanggan/vendor |

Contoh: `GET /v1/reports/receivable-aging?asOf=2026-09-30&groupBy=party`.
400: filter/tanggal tidak valid atau volume melewati batas aman; 401: belum login; 403: tidak punya read. Jangan menyajikan 403 sebagai data kosong.

## Membaca respons

Envelope `{ code: 200, message, data }`. Semua angka uang mengikuti `data.precision` (0–4). Gunakan total dari server; jangan menjumlahkan invoice yang sudah dibulatkan di FE.

- `kind`, `asOf`, `precision`, `groupBy`, `buckets`: metadata laporan.
- `summary.total`, `summary.invoiceCount`, `summary.partyCount`, `summary.overdue.{amount,count}`, `summary.over90.{amount,count,percent}`: empat kartu dan jumlah faktur.
- `rows[]`: `{id,name,party,invoiceCount,current,days1to30,days31to60,days61to90,over90,total,invoices[]}`. Sudah diurut total menurun.
- `invoices[]`: daftar datar hasil filter. Tiap invoice memuat `id`, `documentType` (`sale`, `purchaseBill`, `expense`), `transactionNumber`, `referenceNumber`, `transactionDate`, `dueDate`, `party`, `unit`, `daysPastDue`, `agingBucket`, `originalAmount`, `paidAmount`, `returnedAmount`, `creditAppliedAmount`, `remainingAmount`.
- `totals` dan `percentages`: lima kolom umur + `total`; percentages dalam skala 0–100. Total nol menghasilkan 0%, bukan NaN.
- `reconciliation`: `scope='site'`, `invoiceBalance`, `ledgerBalance`, `difference=invoiceBalance-ledgerBalance`, `status=MATCHED|DIFFERENCE`, `accounts[]`, `journals[]`, `ledgerUrl`.
- `outsideAging[]` pada hutang: retensi dan barang diterima belum ditagih, terpisah dari totals/aging. Retensi yang sudah dilepas ke akun hutang dagang mengikuti faktur pelepasan retensi.
- `futureInvoices.{count,amount,message}`: faktur setelah tanggal laporan yang belum masuk umur; belum masuk umur; total meja kerja AR hari ini tetap mencakupnya sebagai komponen terpisah.
- `warnings[]`: informasi kualitas data legacy; tampilkan. Selisih buku besar dan peringatan jangan ditutupi atau diubah menjadi cocok.

Kelompok BE sudah dipakai bersama laporan, kartu umur Piutang Usaha, ringkasan penjualan, dan ringkasan pembelian. Kunci prototipe `d30/d60/d90/old` dipetakan menjadi `days1to30/days31to60/days61to90/over90`. Hari jatuh tempo masih `current`. Tidak perlu rumus umur kedua di FE.

`reconciliation` selalu seluruh site, sedangkan summary, rows dan totals mengikuti search/partyId. Tulis label “Cek buku besar seluruh site”. `journals[].amount` adalah mutasi buku besar; tampilkan kolom `differenceAmount` untuk kontribusi selisih (saldo faktur dikurangi buku besar). Tampilkan `accounts[]` (kode/nama/debit/kredit), `transactionDate`, nomor jurnal, `invoiceIds`, dan alasan. Gabungkan dengan `adjustments[]` untuk dokumen tanpa jurnal/pembulatan. `explainedDifference` adalah jumlah kontribusi dan `unexplainedDifference` harus nol; jangan menamai mutasi sebagai kontribusi. URL jurnal/buku besar tetap membutuhkan hak General Ledger. Field baru bersifat tambahan: selama rollout, field opsional yang belum ada ditampilkan sebagai tidak tersedia.

Unit hanya tersedia dari kontak bertipe `Unit`; pelanggan tanpa data unit masuk “Tanpa unit”. Belum ada relasi tower/unit terpisah pada pelanggan di schema BE. Jangan mengarang tower/unit dari nama.

## Checklist implementasi kedua FE

1. Daftarkan dua laporan di Pusat Laporan Keuangan dan pencarian katalog. Tambahkan permission ke store FE dan guard masing-masing halaman, bukan memakai permission Neraca.
2. Buat filter satu tanggal Jakarta (jangan `toISOString().slice(0,10)` untuk hari lokal), kelompok, pencarian, serta empat kartu. Batasi date picker sampai hari ini.
3. Render matrix, baris Total dan % dari total. Gunakan `rows[].invoices` untuk expand; link invoice berdasarkan `documentType`, kontak berdasarkan `party.id`.
4. Positif format sesuai precision site, negatif dalam kurung/merah, nol sebagai “-”. Angka rata kanan. Tabel ponsel horizontal scroll dengan kolom nama sticky.
5. Render status rekonsiliasi hijau/merah dan daftar jurnal yang tersedia. Selalu tampilkan pesan jika ada warnings. AP tampilkan `outsideAging` di bawah total; tautkan retensi ke halaman Retensi bila tersedia.
6. Tambahkan tautan “Lihat laporan” pada kartu umur meja kerja dengan `asOf=hari ini`, serta tautan balik “Tagih dari Piutang Usaha” / “Ajukan bayar dari Hutang Usaha”. Total kerja AR tetap mencakup faktur masa depan; kartu umur tidak, gunakan `futureInvoices` sebagai keterangannya.
7. Download server memakai filter yang sama. Jangan melakukan export dari baris layar yang terpotong pagination client.
8. Jalankan lint/build FE masing-masing, uji permission/no-permission, kosong, negatif, precision 0/4, tanggal lampau, search, expand, ponsel, PDF/Excel/CSV dan print. Cek hari ini dengan kartu umur; periksa Jan–Nov 2026 menggunakan data deployment sebelum menutup tiket.

## Catatan akuntansi untuk integrator

Default seed backend accounts_payable adalah **2-20200**, berbeda dari akun prototipe **2-10200**. Laporan membaca mapping site, akun yang benar-benar disimpan pada faktur/biaya dan kontak, serta akun legacy 2-10200 dan keluarga 2-10000 beserta turunannya. Retensi 2-10160 dan barang diterima belum ditagih 2-10150 dikeluarkan dari umur. Tidak ada mapping site yang diubah oleh laporan ini. Akun aktual produksi tetap harus dikonfirmasi lewat `reconciliation.accounts`, bukan diasumsikan dari prototipe.

Saldo historis memakai tanggal jurnal, termasuk tanggal jurnal pembalik. Alur void BE saat ini dapat membalik pada tanggal jurnal asal, sehingga laporan mengikuti efek pembukuan yang mundur itu, bukan timestamp tombol void. AP pembayaran memakai jurnal PV, bukan tanggal PR atau waktu administrasi paidAt. Denda dan penyesuaian AR memakai jurnal bertanggal agar tidak tertarik ke masa lampau.

Retur AP yang menyisakan kredit vendor tetap melekat sebagai sisa negatif di faktur sumber sampai di-refund atau dipindahkan. `returnedAmount` adalah retur net setelah refund per tanggal; `creditAppliedAmount` dapat negatif pada faktur sumber ketika kreditnya dipindah ke faktur lain, sehingga jumlah invoice tetap cocok dengan jurnal tanpa menghitung kredit dua kali.

Alokasi kredit AP baru menyimpan `voidedAt`; aplikasi lama tanpa tanggal/jurnal pembatalan ditandai warning. Tidak ada migrasi massal atau perubahan saldo tersimpan. Pembacaan dokumen historis juga mencakup data soft-delete agar status saat ini tidak menghapus sejarah.

## Artefak dan verifikasi

- Kontrak rinci: `docs/PRO-158-AGING-API.md`.
- Postman All Features: https://go.postman.co/collection/30956136-e8bf2dec-4d61-4eaf-9669-100bd9b51f7c ; folder **PRO-158 · Laporan umur piutang dan hutang** (14 request, assertion tersimpan, dua contoh sintetis). Contoh akun AP di SaaS menggunakan kode DEMO, bukan mapping internal.
- Salinan collection: `postman/pro158-aging.postman_collection.json`; bukti ID sinkronisasi: `postman/pro158-mcp-sync.json`.
- Contoh PDF/Excel/CSV sintetis untuk kedua laporan: `docs/examples/pro158/`. PDF dirender dan diperiksa visual, mencakup 30 invoice dan precision 4.
- Laporan cek serta batas verifikasi: `docs/PRO-158-VERIFICATION.md`.

Backend belum diverifikasi terhadap API atau data produksi. Hasil rekonsiliasi fixture tidak boleh ditulis sebagai hasil saldo site produksi. Tidak ada perubahan atau publish FE production dalam pekerjaan ini.

## Tindak lanjut review Raga

- Acuan lengkap: [PRO-158-RAGA-RETEST.md](PRO-158-RAGA-RETEST.md).
- AR overview/customers/invoices/drawer dan AP hutang per vendor memakai snapshot sama. Sertakan saldo negatif dan status PAID yang masih punya saldo negatif; jangan memberi aksi pembayaran baru untuk nilai <= 0. Filter/paging UI tidak boleh mengubah total site atau data ekspor.
- Kredit retur AP sudah masuk sebagai saldo negatif faktur sumber. `credit` / pengurang `netPayable` pada hutang per vendor sekarang hanya uang muka yang belum digunakan, sehingga retur tidak dipotong dua kali. Ketersediaan uang muka/kredit merupakan informasi operasional saat ini; saldo umur tetap historis.
- FE pribadi: kartu ringkas dengan nilai penuh pada title/label aksesibilitas, persentase Indonesia, negatif merah, hari lewat tempo, tautan kontak dengan permission, pager 25 baris di dalam kartu, dan modal akun/debit/kredit/kontribusi. Rizky sudah menyatakan minor production selesai di komentar 10526; komponen FE pribadi bukan kode production Rizky.
- UAT data produksi (termasuk FKT/2026/11/0005) masih perlu dilaksanakan; hasil sintetis tidak membuktikan angka produksi. Tidak ada perbaikan/migrasi data transaksi pada pekerjaan ini.

### AR exception fields

Total operasional AR hari ini tetap mencakup faktur masa depan sesuai spesifikasi. `summary.agingTotal` menyatakan komponen yang masuk umur, `futureInvoices` jumlah/nilai terpisah, dan `reconciliation.forward.adjustment` mengurangkan komponen masa depan untuk menuju posisi laporan. Baris pelanggan juga memiliki `agingTotal` dan `futureInvoices`; drawer dan daftar faktur tetap memuat dokumen masa depan pada hari ini. Invoice `excludedFromAging=true` harus diberi keterangan "Faktur masa depan"; field legacy `aging` tetap memiliki nilai current untuk kompatibilitas, tetapi bukan anggota bucket current pada agregasi. Kartu ringkasan AR lama memperoleh `agingTotal` dan `futureInvoices` tambahan. Saldo operasional dokumen masa depan mengikuti remainingAmount yang sudah tersimpan; laporan per tanggal dan rekonsiliasi tetap mengecualikan jurnal/dokumen masa depan. Untuk tanggal historis, adapter tidak menambahkan dokumen operasional masa depan.

Pada presisi rendah, `forward.roundingAdjustment` menjelaskan perbedaan pembulatan komponen masa depan terhadap total mentah; gunakan `forward.adjustment` untuk menjembatani total kerja ke total umur, jangan mengurangi komponen yang sudah dibulatkan sendiri.
