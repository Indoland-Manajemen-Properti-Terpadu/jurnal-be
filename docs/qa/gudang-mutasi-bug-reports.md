# Laporan Bug: Gudang dan Mutasi Stok (PRO-102)

**Cakupan:** menu Gudang dan Mutasi Stok (saldo stok, riwayat mutasi, Pindah barang) serta penerimaan barang yang mencatat stok.
**Branch:** BE `feat/warehouse-master-PRO-102`, FE (AccountingSandbox) `feat/gudang-PRO-102`. Belum di-commit.
**Lingkungan uji:** Linux, Node 20.20.1, MongoDB lokal (replica set), browser bawaan aplikasi desktop Claude (Chromium, viewport 1024x894), login `test.superadmin@proapps.id` (role superadmin).
**Status verifikasi:** tiap laporan menyebut apakah sudah direproduksi atau hanya berdasarkan pembacaan kode. Jangan anggap yang bertanda "dari kode" sudah terbukti.

Ringkasan: 1 belum terreproduksi (menunggu info), 3 sudah diperbaiki (no 2, 3, 4), 3 terbuka (no 5, 6, 7).

| No | Judul | Severity | Status |
|---|---|---|---|
| 1 | 500 Internal Error dilaporkan di Gudang/Mutasi | High | Belum bisa direproduksi, butuh info |
| 2 | Form penerimaan barang tanpa pilihan gudang | High | Diperbaiki (FE), diverifikasi di browser |
| 3 | Nonaktifkan gudang tidak mengecek PO dan pindah barang yang belum selesai | Medium | Diperbaiki, diuji di service |
| 4 | Dropdown Penanggung jawab kosong untuk role tanpa akses Kas Kecil | Medium | Diperbaiki, route belum diuji lewat HTTP |
| 5 | Menu Gudang dan Mutasi Stok tidak muncul untuk role yang sudah ada | Medium | Terbuka (terverifikasi) |
| 6 | Detail gudang tidak sama dengan prototipe (jabatan, pembuat) | Low | Terbuka (terverifikasi) |
| 7 | Nomor penerimaan default `GR/...`, prototipe `FPB/...` | Low | Terbuka (terverifikasi) |

---

# Bug Report: 500 "Internal Error" muncul saat memakai Gudang atau Mutasi Stok

## Description
Pengguna melaporkan layar "500 Internal Error" saat memakai menu Gudang atau Mutasi Stok. Halaman, aksi, dan waktu kejadiannya belum diketahui, dan bug belum bisa direproduksi.

## Environment
- **Device**: Desktop
- **OS**: Linux
- **Browser/App Version**: belum diketahui (laporan dari pengguna)
- **User Role/Permissions**: belum diketahui
- **Server**: `node src/index.js` di port 3000 (mulai 19:09), `NODE_ENV=development`

## Severity
High - kegagalan di dua menu baru, tetapi dampaknya belum bisa dinilai tanpa data reproduksi.

## Steps to Reproduce
Belum ada. Sudah dicoba tanpa hasil 500, semuanya terhadap server port 3000 sebagai superadmin:
1. `GET /v1/warehouses` (status active/all, paging), `/options`, `/:id`, `/:id/stock`, `/:id/audit-log` untuk keempat gudang.
2. `POST /v1/warehouses` dengan payload yang persis dikirim FE (kolom kosong, `picUserId: null`), lalu `PUT`, `PATCH .../status`, `DELETE`.
3. `PUT /v1/warehouses/:id/min-stock`, mengubah dan mengosongkan `picUserId`.
4. `GET /v1/stock/balances` (dengan dan tanpa `asOf`), `/movements` (filter type, warehouse, tanggal), `/export?scope=balances|movements`, `/transfers`.

## Expected Behavior
Semua permintaan di atas berhasil, atau gagal dengan 4xx yang jelas.

## Actual Behavior
Semua mengembalikan 200 (atau 201). Respons 500 yang dilaporkan tidak muncul.

## Visual Evidence
Belum ada. Mohon tangkapan layar halaman dan baris `error:` dari terminal server.

## Console/Error Logs
```
Log server port 3000 keluar ke terminal pengguna (/dev/pts/0), tidak bisa dibaca dari sesi ini.
Terminal lain menampilkan: error: Error: listen EADDRINUSE: address already in use :::3000
                          [nodemon] app crashed - waiting for file changes before starting...
```

## Additional Notes
- Dugaan yang belum terbukti: 500 muncul saat server lama masih jalan atau saat nodemon crash karena port 3000 dipegang proses lain. Kode lama punya route `/:warehouseId` dan tidak punya `/options`, jadi `GET /v1/warehouses/options` ke server lama akan menjadi CastError dan 500.
- Info yang dibutuhkan: URL halaman, aksi yang diklik, baris `error:` dan stack pertama dari terminal server, dan akun yang dipakai.

---

# Bug Report: Form penerimaan barang tidak punya pilihan gudang

## Description
Form "Catat penerimaan" di Pembelian tidak mengirim `warehouse`. Setelah penerimaan barang mencatat stok, site dengan lebih dari satu gudang aktif tidak bisa menerima barang persediaan lewat UI, karena API meminta gudang dipilih.

## Environment
- **Browser/App Version**: browser bawaan aplikasi desktop (Chromium)
- **User Role/Permissions**: superadmin
- **Data**: 3 gudang aktif (GDG-001, GDG-002, GDG-003)

## Severity
High - penerimaan barang persediaan adalah jalur utama stok masuk, dan tanpa pilihan gudang jalur itu tertutup di UI.

## Steps to Reproduce
1. Pastikan ada lebih dari satu gudang aktif dan satu PO Disetujui dengan produk dilacak stoknya (mis. `DEMO-PO/4`, Tinta printer 5 box).
2. Buka Pembelian > Pesanan (PO) > buka PO > klik "Catat penerimaan".
3. Isi tanggal dan jumlah, klik "Simpan penerimaan" (sebelum perbaikan form tidak punya field gudang).

## Expected Behavior
Pengguna memilih gudang tujuan, dan barang masuk ke gudang itu.

## Actual Behavior
Sebelum perbaikan form tidak menampilkan pilihan gudang. Menurut `warehouse.service.js#resolveWarehouse`, permintaan tanpa `warehouse` pada site dengan lebih dari satu gudang aktif ditolak 400 "Gudang wajib dipilih". Ini **terbukti** saat form penerimaan baru dipakai di browser (log server: `POST /v1/goods-receipts 400`). Perbaikan akhir di BE: tanpa `warehouse` dipakai gudang di PO, lalu **gudang utama** (sesuai tiket: nilai default gudang utama), tidak lagi ditolak.

## Visual Evidence
Setelah perbaikan: form menampilkan "Gudang tujuan" (default Gudang Utama). Penerimaan `GR/2026/00004` ke Gudang Lt. 3 tersimpan.

## Console/Error Logs
```
Tidak ada (tidak direproduksi sebelum perbaikan).
```

## Additional Notes
- Setelah perbaikan diverifikasi: Tinta printer jadi 9 di GDG-001 dan 5 di GDG-003, nilai persediaan Rp 12.860.000, banner "Cocok dengan buku besar" tetap hijau. Void penerimaan mengembalikan saldo ke Rp 11.935.000.
- Perbaikan: `ReceiptForm.svelte` memuat `GET /v1/warehouses/options` dan mengirim `warehouse`. Field disembunyikan bila daftar kosong (role tanpa akses Gudang).

---

# Bug Report: Nonaktifkan gudang tidak mengecek PO dan pindah barang yang belum selesai

## Description
Tiket PRO-102 meminta nonaktifkan gudang ditolak bila ada PO yang belum diterima ke gudang itu atau ada pindah barang yang belum selesai. Saat ini hanya dua alasan yang dicek: gudang utama dan stok tidak nol.

## Environment
- **Server**: branch `feat/warehouse-master-PRO-102`
- **User Role/Permissions**: superadmin

## Severity
Medium - gudang bisa dinonaktifkan padahal masih ada penerimaan PO yang menuju ke sana, sehingga penerimaan berikutnya gagal.

## Steps to Reproduce
(berdasarkan kode, belum dijalankan; PO belum bisa menunjuk gudang)
1. Buat PO Disetujui yang belum diterima.
2. Nonaktifkan gudang kosong yang bukan utama lewat menu ⋯ > Nonaktifkan.

## Expected Behavior
Ditolak 409 dengan daftar alasan yang memuat "PO belum diterima".

## Actual Behavior
Berhasil dinonaktifkan. `getDeactivationReasons` hanya mengisi `isDefault` dan `stockedProducts`. Kode `OPEN_PURCHASE_ORDER` dan `OPEN_TRANSFER` ada di `warehouse.rules.js` tetapi tidak pernah diisi.

## Visual Evidence
Tidak ada.

## Console/Error Logs
```
Tidak ada.
```

## Additional Notes
- Penyebab: PR/PO belum membawa `warehouse`, jadi tidak ada yang bisa dihitung. Pindah barang langsung diposting (tidak ada status belum selesai), jadi alasan itu belum relevan. Tercatat di komentar `shortcut` pada `getDeactivationReasons`.
- **Diperbaiki:** PO punya field `warehouse` opsional (form PO punya pilihan Gudang tujuan, penerimaan memakainya sebagai default), dan `getDeactivationReasons` menghitung PO Disetujui/Sebagian diterima yang menunjuk gudang itu. Diuji di service: PO terbuka yang menunjuk GDG-003 membuat nonaktifkan ditolak 409 `OPEN_PURCHASE_ORDER`; tanpa PO berhasil. Pindah barang diposting langsung, jadi tidak pernah ada yang belum selesai. PR belum membawa gudang.

---

# Bug Report: Dropdown Penanggung jawab kosong untuk role tanpa akses Kas Kecil

## Description
Form tambah/ubah gudang mengisi daftar Penanggung jawab dari `GET /v1/petty-cash/lookups`, yang hanya bisa dibaca role yang punya menu Kas Kecil.

## Environment
- **User Role/Permissions**: role yang punya hak Gudang (`JP-STOCK`) tetapi tidak punya hak Kas Kecil

## Severity
Medium - penanggung jawab tidak bisa dipilih oleh pengelola gudang yang bukan kasir.

## Steps to Reproduce
(berdasarkan kode, belum dijalankan dengan role seperti itu)
1. Login sebagai user dengan `JP-STOCK` create/update tetapi tanpa Kas Kecil.
2. Buka Gudang > Tambah gudang > buka dropdown Penanggung jawab.

## Expected Behavior
Daftar pengguna site muncul.

## Actual Behavior
Lookup mengembalikan 403 dan `users()` mengembalikan daftar kosong, sehingga dropdown kosong tanpa penjelasan.

## Visual Evidence
Tidak ada.

## Console/Error Logs
```
Tidak ada.
```

## Additional Notes
- **Diperbaiki:** `GET /v1/warehouses/pic-options` (hak baca Gudang) dan form memakainya. Pemanggilan service terbukti mengembalikan 5 pengguna; route HTTP-nya belum sempat diuji karena login uji gagal pada percobaan itu.

---

# Bug Report: Menu Gudang dan Mutasi Stok tidak bisa diakses role yang sudah ada

## Description
Role di database yang sudah ada tidak punya hak `JP-STOCK`, `JP-STOCK-CARD`, dan `JP-STOCK-TRF`, sehingga semua endpoint baru menjawab 403 "Forbidden Access Role" sampai skrip sinkron dijalankan.

## Environment
- **Database**: `test` (lokal)
- **User Role/Permissions**: `test.admin.admin@proapps.id`, role Admin

## Severity
Medium - fitur tidak terlihat dan tidak bisa dipakai setelah deploy, sampai langkah manual dilakukan.

## Steps to Reproduce
1. Login sebagai `test.admin.admin@proapps.id` lalu buat token akses.
2. `GET /v1/stock/balances`, atau `GET /v1/warehouses`.

## Expected Behavior
Role default Admin dapat mengakses menu sesuai `menuAccessRolePermission.migration.js`.

## Actual Behavior
403 "Forbidden Access Role". `node scripts/check-user-menu-access.js test.admin.admin@proapps.id JP-STOCK JP-STOCK-CARD JP-STOCK-TRF JP-ASSET` menunjukkan `----` untuk keempatnya, termasuk `JP-ASSET`, dan menjalankan `node scripts/sync-menu-permissions.js` tidak mengubahnya.

## Visual Evidence
Tidak ada.

## Console/Error Logs
```
{"code":403,"message":"Forbidden Access Role"}
```

## Additional Notes
- Superadmin lolos karena `menuAccess` melewatkannya.
- Perlu dicek apakah role Admin di DB ini sengaja kosong. Di environment lain jalankan `node scripts/sync-menu-permissions.js` setelah deploy.

---

# Bug Report: Detail gudang tidak sama dengan prototipe (jabatan penanggung jawab dan pembuat)

## Description
Halaman detail gudang di prototipe menampilkan jabatan penanggung jawab ("Building Manager") dan pembuat "Admin Sistem". Di implementasi jabatan tidak ada dan pembuat memakai nama user yang membuat.

## Environment
- **Browser/App Version**: browser bawaan aplikasi desktop (Chromium)
- **User Role/Permissions**: superadmin

## Severity
Low - kosmetik, tidak memengaruhi fungsi.

## Steps to Reproduce
1. Buka Gudang > klik GDG-002 (Gudang Lt. 2).
2. Lihat bagian Informasi gudang.

## Expected Behavior
Penanggung jawab "Budi Hartono" dengan jabatan "Building Manager" (prototipe).

## Actual Behavior
Penanggung jawab "Budi Hartono" tanpa jabatan. Kolom Dibuat: "TEST ADMIN · 20 Nov 2026".

## Visual Evidence
Halaman `/warehouses/6b0036f357630ae6caa1c990`.

## Console/Error Logs
```
Tidak ada.
```

## Additional Notes
- Model `User` tidak punya field jabatan, dan tiket tidak memintanya. Konfirmasi dengan pemberi tiket apakah jabatan perlu ditampilkan.

---

# Bug Report: Nomor penerimaan barang otomatis memakai prefiks `GR`, prototipe `FPB`

## Description
Nomor dokumen penerimaan barang default sistem berbentuk `GR/2026/00004`. Prototipe memakai `FPB/2026/11/0002`.

## Environment
- **User Role/Permissions**: superadmin

## Severity
Low - kosmetik. Nomor di data demo sudah diganti manual oleh skrip seed.

## Steps to Reproduce
1. Catat penerimaan barang dari PO Disetujui (Pembelian > Pesanan > Catat penerimaan).
2. Lihat nomor penerimaan yang terbentuk.

## Expected Behavior
`FPB/<tahun>/<bulan>/<urut 4 digit>` seperti prototipe.

## Actual Behavior
`GR/2026/00004` (prefiks `GR`, urutan tahunan 5 digit). Format default ada di `purchase.constant.js` (`DEFAULT_NUMBER_PREFIX`) dan `purchaseNumber.js`.

## Visual Evidence
Penerimaan `GR/2026/00004` di Pembelian > Penerimaan.

## Console/Error Logs
```
Tidak ada.
```

## Additional Notes
- Mengubah default memengaruhi site baru. Alternatif: atur format di Settings > Number format (hanya prefiks + 5 digit + sufiks, tidak bisa bulan).
