# PRO-193: periode Pembelian dan Biaya

Implementasi mencakup Ringkasan, Permintaan, Pesanan, Penerimaan, Tagihan Vendor, Pembayaran (PR dan Payment Voucher), Retur Pembelian, dan Biaya. Frontend pribadi: repository AccountingSandbox. Handoff frontend dev, staging, dan production: Rizky Dwi Santoso melalui [PRO-193](https://proapps1.atlassian.net/browse/PRO-193).

## Kontrak API

Semua endpoint daftar menerima parameter berikut. Filter diterapkan oleh backend pada `transactionDate`, dengan kalender Asia/Jakarta.

| Parameter | Perilaku |
| --- | --- |
| `period` | `this_month` (bawaan), `last_month`, `this_quarter`, `this_year`, `last_year`, `custom`, `all` |
| `startDate`, `endDate` | Tanggal inklusif `YYYY-MM-DD` untuk `custom`. Satu batas boleh kosong. Rentang terbalik ditolak. Parameter tanggal tanpa `period` juga berarti custom. |
| `search` | Pencarian nonkosong memakai semua tanggal; filter site, izin, status, vendor, dan filter lain tetap berlaku. |
| `page`, `limit` | Hanya untuk paginasi daftar. Ekspor mengambil seluruh hasil yang cocok. |

Periode preset memakai akhir bulan, kuartal, atau tahun penuh. `data.period` berisi `selected`, `mode`, `startDate`, `endDate`, `searchAllDates`, dan `label`. Saat pencarian aktif, `selected` tetap menyimpan pilihan pengguna, sedangkan `mode=all` dan `searchAllDates=true`.

| Daftar | Endpoint GET |
| --- | --- |
| Permintaan | `/v1/purchase-requests` |
| Pesanan | `/v1/purchase-orders` |
| Penerimaan | `/v1/goods-receipts` |
| Tagihan Vendor | `/v1/purchase-bills` |
| Pembayaran (PR) | `/v1/purchase-payment-requests` |
| Payment Voucher | `/v1/purchase-payments` |
| Retur Pembelian | `/v1/purchase-returns` |
| Biaya | `/v1/purchase-bills/expenses` |

Tambahkan `/export?format=xlsx|csv|pdf` dengan filter yang sama. File mencantumkan periode efektif, termasuk label semua tanggal saat pencarian aktif. Presisi mengikuti pengaturan site. Ekspor kosong ditolak dengan 400. Ekspor Retur dan Payment Voucher menggunakan permission read dari daftar masing-masing; tidak ada permission baru atau perubahan token API.

`GET /v1/purchase-dashboard/summary` dan `/actions` menerima periode yang sama. Ringkasan menyediakan `outsidePeriod.actions` dan, untuk pemegang izin laporan pembelian, `outsidePeriod.payables={count,amount}`. Hutang disaring menurut tanggal dokumen dengan saldo berjalan, bukan saldo historis pada akhir periode. Dokumen masa depan dalam periode tetap tercakup. Snapshot laporan umur hutang historis tetap memakai aturan tanggalnya sendiri.

## Frontend dan handoff Rizky

1. Tampilkan pilihan periode dan kedua input tanggal sejajar dengan pencarian/filter. Ringkasan tidak menawarkan Semua tanggal; daftar menawarkannya. Mengedit tanggal memilih Tanggal lain.
2. Simpan periode, tanggal, pencarian, filter, dan halaman di query URL. Gunakan navigasi pengganti URL agar membuka dokumen lalu kembali memulihkan filter.
3. Tampilkan “Hasil pencarian dari semua tanggal.” tanpa membuang pilihan periode pengguna. Setelah pencarian dikosongkan, periode kembali berlaku.
4. Kirim filter yang sama untuk tabel dan ekspor. Nonaktifkan ekspor saat kosong, sedang memuat, atau gagal. Jangan menyaring seluruh data di browser.
5. Tampilkan jumlah/nilai hutang dan tindakan di luar periode beserta akses untuk meninjaunya. Ikuti izin API; jangan menampilkan nilai hutang kepada pengguna tanpa izin laporan pembelian.
6. Pemilih dokumen transaksi memakai `period=all` agar dokumen lama yang masih terbuka tetap dapat dipilih.

Terapkan dan uji kontrak ini pada frontend dev, staging, dan production. Collection MCP [All Features](https://go.postman.co/collection/30956136-e8bf2dec-4d61-4eaf-9669-100bd9b51f7c), folder `Purchase (Pembelian) / 12. PRO-193 · Filter periode Pembelian dan Biaya`, berisi 67 request GET dan ekspor. Gunakan `base_url` dan `accessToken` environment tujuan. Salinan kontrak tersimpan di `postman/pro193-purchase-periods.postman_collection.json`.

Perubahan ini disiapkan pada branch fitur untuk review. Belum ada klaim deployment atau pengujian live dev/staging/production. Tidak ada migrasi data yang diperlukan.

## Verifikasi

- Pemeriksaan permission: 556 route lulus.
- Tes unit Pembelian/Biaya/Pembayaran: 63 suite, 468 tes lulus.
- `node --test tests/contract/pro193-periods.test.cjs`: dua tes service dengan akses database diganti fixture; memeriksa delapan daftar, batas site, ringkasan hutang/tindakan luar periode, dokumen masa depan, dan izin nilai hutang.
- Frontend: 15 tes periode/ekspor lulus, tes browser lokal dengan seluruh API diganti fixture lulus, `npm run check` menghasilkan 0 error, dan `npm run build` berhasil. Lint file yang berubah lulus.
- Suite backend lengkap: 253 suite lulus, delapan suite gagal; enam tes gagal juga terulang pada kode awal. Kegagalannya terkait kompatibilitas Jest/Mongoose, fixture ekspor laporan lain, dan berkas helper tes yang hilang. Lint seluruh repo juga masih menemukan masalah pada berkas yang tidak berubah.

Jalankan tes backend dengan konfigurasi test terisolasi (`NODE_ENV=test`, `SKIP_MIGRATION_ON_IMPORT=true`, URL Mongo lokal yang tidak dihubungi oleh fixture, dan nilai konfigurasi dummy). Jangan memakai database dev. Tes browser: jalankan Vite lokal dan `node --test tests/pro193-period.e2e.mjs`; `PLAYWRIGHT_MODULE_PATH` dan `CHROMIUM_PATH` dapat menunjuk instalasi browser lokal.
