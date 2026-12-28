# PRO-202 — Impor Biaya sebagai Draf

Referensi: https://proapps1.atlassian.net/browse/PRO-202 dan prototipe `src/pages/Pembelian/expenseImport.js`.

## Kontrak API

Semua endpoint memakai autentikasi dan site aktif dari request, bukan site dari file.

| Endpoint | Hak MENU.EXPENSE | Perilaku |
| --- | --- | --- |
| GET `/v1/purchase-bills/expenses/import/template` | read | XLSX dengan 17 kolom Indonesia, tiga kelompok, isi mulai baris 6, petunjuk, contoh, referensi terbaru |
| POST `/v1/purchase-bills/expenses/import` | create | Multipart `file` (.xlsx/.csv UTF-8, maksimum 5 MB/5000 baris); pratinjau tanpa menyimpan |
| POST `/v1/purchase-bills/expenses/commit/import` | create | Multipart `file` identik + `previewToken`; semua draf disimpan dalam satu transaksi |
| GET `/v1/purchase-bills/expenses?status=draft&period=all` | read | Filter Draf, dapat digabung dengan filter daftar lainnya |

Pratinjau mengembalikan `precision`, `totalRows`, `validRows`, `invalidRows`, `totalDocuments`, `canImport`, `columns`, `rows[{rowNumber,values,errors:[{field,message}]}]`, dan `previewToken` bila semua baris valid. Jumlah tagihan dan pembayaran penerima ada pada baris pertama tiap tagihan. Token berlaku 30 menit, terikat file, site, pengguna, referensi dan hasil perhitungan. Commit memvalidasi ulang referensi dan data, lalu mengembalikan `imported`, `importedLines`, `failed:0`, `expenseIds`, `expenseStage:DRAFT`.

## Aturan dan kesesuaian template

- Penerima + No. Tagihan + Tanggal Tagihan yang sama menjadi satu biaya. Ketiganya diulang pada setiap rincian; isian tingkat tagihan lain cukup pada baris pertama. Tanpa nomor: satu baris satu biaya.
- Template mengikuti kelompok TAGIHAN / RINCIAN BIAYA / TAMBAHAN, baris header 5, data 6, sheet petunjuk dan referensi penerima/rekening/akun/pajak. Tidak mengisi data contoh sebagai transaksi.
- Dropdown diambil dari site saat unduh; nama penerima kembar diberi nomor kontak/ID sebagai pembeda. Akun beban hanya akun daun kelompok 5/6 yang diizinkan form. Kode akun saja diterima dan divalidasi ulang server.
- Kosong status = Belum dibayar; jatuh tempo = tanggal tagihan + 14 hari. Sudah dibayar mewajibkan rekening kas/bank dan tanggal bayar; jatuh tempo harus kosong.
- Tanggal memakai DD/MM/YYYY atau YYYY-MM-DD; sel tanggal Excel diterima. Tanggal tagihan/bayar tidak boleh masa depan, jatuh tempo/bayar tidak boleh sebelum tagihan.
- Harga positif tanpa Rp/pemisah ribuan/rumus. Pajak aktif pertama dan kedua harus berbeda; kedua pajak boleh sama-sama menambah atau memotong. Tarif dan DPP mengikuti pengaturan pajak, akun pajak divalidasi sebagai akun yang dapat diposting. `taxes` pada payload form/preview juga menerima hingga dua ID pajak agar form dan impor memakai perhitungan yang sama.
- Harga Termasuk Pajak kosong = Tidak. Harga eksklusif dikonversi ke nilai tagihan inklusif sebelum melewati kalkulator form. Snapshot pajak memakai `items.taxDetails.account` yang sudah terdaftar di `ACCOUNT_REFERENCES`.
- Kolom wajib, referensi tidak dikenal/ambigu, konflik header, rincian kembar, faktur pajak tanpa pajak, dan potongan melebihi tagihan dilaporkan per nomor baris.
- Duplikat aktif memakai penerima/nomor/tanggal; tanpa nomor memakai penerima/tanggal/rincian. Ditolak, dibatalkan dan void tidak dihitung. Receipt file serta lock transaksi mencegah penyimpanan ulang/bersamaan.

## Draf, bukti, dan verifikasi

Impor memakai persiapan dan guard `saveDraftData` form, lalu menyimpan PurchaseBill dengan `status=DRAFT`, `expenseStage=DRAFT`. Tidak memanggil submit, approval, atau jurnal. Hutang/laporan pembukuan tetap hanya menghitung status yang dibukukan. Draf muncul pada Perlu tindakan pembuat (hak update), serta filter Draf.

AccountingSandbox: Pembelian → Biaya → Ajukan biaya → Impor biaya; setelah Simpan, buka draf → Lengkapi & ajukan. Rincian/catatan dapat diperbaiki dan bukti dilampirkan. Ajukan tanpa bukti diblokir UI dan backend. Kegagalan unggah/pengajuan tidak menghapus draf; unggah yang berhasil tidak diulang saat retry pengajuan.

Verifikasi tetap memakai alur EXPENSE dan `createJournalTransaction`. Pajak terkonfigurasi per rincian tidak menyalakan kembali PPh legacy pada rincian tanpa pajak. Komponen pajak dibukukan ke akun masing-masing; pembulatan tetap seimbang. Klaim nomor bukti biaya mengikuti penerima/tanggal untuk nomor tagihan berulang, sementara nomor faktur pajak dan pemeriksaan silang kas kecil tetap berlaku.

## Postman dan handoff

All Features → Purchase (Pembelian) → **13. PRO-202 · Impor Biaya sebagai Draf**. Sepuluh request disinkronkan melalui MCP; identitas request ada di `postman/pro202-mcp-sync.json`, salinan kontrak di `postman/pro202-expense-import.postman_collection.json`. Gunakan environment dev/staging dan site uji; pilih berkas lokal pada request multipart. Request live belum dijalankan.

Handoff frontend dev, staging dan production untuk Rizky: gunakan tiga endpoint impor di atas, simpan file asli untuk commit, tampilkan seluruh `rows.errors`, blokir Simpan jika `canImport=false`, tampilkan jumlah tagihan terpisah dari jumlah rincian, tambahkan filter `status=draft`, serta tautan ke detail pada Perlu tindakan. Hak create untuk impor, read untuk template/daftar, update dan kepemilikan draf untuk melengkapi/mengajukan. Production mengikuti proses rilis frontend tim; permintaan ini hanya mendorong kode ke dev/staging.

## Validasi

Tes backend mencakup pengelompokan, kesalahan baris, formula/batas file, duplikat, presisi 3, dua pajak berbeda, kesamaan perhitungan saat verifikasi, snapshot dan keseimbangan komponen pajak, transaksi/rollback dan token. Angka penerimaan: 1000000 + PPN 11% / PPh 23 2%, ditambah 500000 tanpa pajak → tagihan 1610000, pembayaran 1590000.

Tes UI menggunakan API yang dicegat lokal; tidak menyentuh database dev. Build, Svelte check, lint file berubah, dan `npm run check:permissions` dijalankan. Lint seluruh repo memiliki kesalahan lama di luar perubahan ini. Verifikasi MongoDB replica-set dan pengajuan/verifikasi live tetap bagian UAT pada site uji; tidak ada integration test pada DB dev.
