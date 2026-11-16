# jurnal-be

Standar proyek (struktur, ESLint, response API, transaksi Mongoose, dll.) ada di [agent.instructions.md](agent.instructions.md). Baca file itu dulu.

## Permissions (RBAC): WAJIB untuk setiap fitur baru

Akses diatur lewat **menu + hak** (create/read/update/delete). Admin mengatur ini di halaman Settings > Roles pada frontend. Setiap endpoint harus dilindungi `auth()` + `menuAccess(MENU.X, ACCESS_METHOD.Y)`.

**Jika fitur atau endpoint baru tidak tercakup oleh menu yang sudah ada, buat permission barunya sekaligus dalam pekerjaan yang sama.** Jangan menumpang di menu lain hanya supaya cepat, dan jangan membiarkan endpoint hanya memakai `auth()`.

Checklist untuk fitur baru:

1. **Konstanta menu** di `src/constant/roles.js` (`MENU`). Gunakan `menuId` baru yang unik, mis. `JP-XXX`. Jangan mengubah atau memakai ulang `menuId` yang sudah ada karena role yang tersimpan merujuk ke sana.
2. **Katalog menu** di `src/models/migrations/menu.migration.js` (`data`):
   - `name` dan `parentMenuId` (jika sub menu).
   - `description`: penjelasan awam dalam bahasa Indonesia tentang apa yang dikontrol menu ini.
   - `actions`: arti tiap hak untuk menu ini (create/read/update/delete) dalam bahasa awam. Tulis aksi nyata seperti "membatalkan (void) jurnal", bukan hanya "hapus".
   - `enabled`: hanya hak yang benar-benar dipakai route (`['r']` untuk laporan, `['r', 'u']` untuk approval, dst). Hak yang tidak dipakai jangan di-enable.
3. **Role default** di `src/models/migrations/menuAccessRolePermission.migration.js`: tentukan role default mana yang mendapat hak ini (`dataPermission`) dan perbarui `description` role bila perlu. Sub menu mewarisi hak parent-nya kecuali disebut sendiri.
4. **Route**: pasang `menuAccess(MENU.X, ACCESS_METHOD.Y)` sesuai jenis aksi: `POST` = create, `GET` (termasuk export) = read, `PUT`/`PATCH` = update, `DELETE`, void, dan arsip = delete. Untuk akses oleh lebih dari satu menu pakai `menuAccess.any([...], method)`.
5. **Aksi sensitif** (approve, void, export, kunci periode, dsb.) yang berbeda tingkat risikonya dari CRUD biasa: pertimbangkan sub menu sendiri agar bisa diberikan terpisah, dan jelaskan di `actions`.
6. **Frontend** (`~/Projects/Indoland/accounting`): menu/halaman baru harus dibatasi dengan `$can(menuId, flag)` dan matriks role otomatis menampilkan `description`/`actions` dari API.
7. **Verifikasi**: jalankan `npm run check:permissions` (memeriksa semua route punya permission dan menu/hak valid), lalu tes unit.

Aturan lain:

- **Jangan menambahkan menu untuk fitur yang belum ada.** Menu yang tidak dipakai route hanya membingungkan admin. Menghapus menu: hapus dari `MENU` dan katalog, migration membersihkan data role.
- Route publik atau yang cukup login saja harus didaftarkan di `PUBLIC_ROUTES` pada `scripts/check-route-permissions.js` beserta alasannya.
- Mengelola user dan role tidak boleh memberi hak melebihi hak pelakunya sendiri (`src/utils/permissionRights.js`). Jangan melonggarkan ini tanpa persetujuan.
- Token API (`x-api-token`, dipakai proapps) hanya berlaku di route pada `API_TOKEN_ROUTES` di `src/utils/apiToken.js` dan dibatasi IP (`API_TOKEN_ALLOWED_IPS`). Jangan memperluas daftar itu tanpa alasan yang jelas.

## Akun (COA): head account, saldo, dan referensi akun: WAJIB untuk fitur yang menyentuh akun

Head account (akun yang punya `subAccount`) hanya mengelompokkan sub akunnya. Head tidak pernah diposting dan saldonya adalah akumulasi sub akunnya. Logika bersama ada di `src/modules/account/account.hierarchy.js` dan `account.references.js`. Detail ada di [agent.instructions.md](agent.instructions.md) bagian 10.

1. **Posting ke akun**: kode baru yang membuat jurnal wajib lewat `createJournalTransaction` (jangan menulis `JournalTransactionDetail` langsung). Jalur yang menerima id akun dari user, file, atau konfigurasi harus memanggil `assertPostableAccounts` (dari `account.hierarchy.js`) sedini mungkin supaya pesan error jelas. Guard aktif jika env `ENFORCE_POSTABLE_ACCOUNTS=true`.
2. **Field baru yang menyimpan id akun** (`ref: 'Account'`): tambahkan ke `ACCOUNT_REFERENCES` di `account.references.js` dan panggil `assertPostableAccounts` saat create/update-nya. Daftar itu dipakai migrasi head account, cek "akun sedang dipakai", dan pemilihan induk. Field yang tidak terdaftar akan menunjuk ke head tanpa ketahuan.
3. **Akun yang sedang dipakai** (ada di `ACCOUNT_REFERENCES`: mapping default, Tax, produk, payment method, kontak, dokumen) tidak boleh dijadikan akun induk. Aturan ini ada di `assertValidHead` dan `getCategoryInfo`. Jangan dilonggarkan, dan jangan membuat jalur lain yang menjadikan akun sebagai head tanpa lewat `assertValidHead`. Hierarki boleh bertingkat (sub akun boleh menjadi head, maksimal 5 level, tanpa siklus: `checkHeadPlacement`). Edit akun boleh memindahkannya (beserta sub akunnya) ke bawah akun lain, yang lalu menjadi head lewat `assertValidHead`; akun yang diedit sendiri tidak menjadi head lewat edit.
4. **Default mapping dan seed** (`DEFAULT_ACCOUNT_MAPPINGS`, produk default, payment method default, COA bawaan): akun default harus akun yang bisa diposting, bukan head. Jika COA bawaan berubah (sebuah akun diberi sub), periksa semua nomor akun di seed. Cek cepat: tidak ada nomor akun di seed yang menjadi `parentAccountNumber` di `account_migrations_data.json`. `seedAccountMappings` melewati head sebagai pengaman, bukan pengganti pemilihan akun yang benar.
5. **Saldo dan saldo normal**: jangan menulis ulang rumus saldo atau saldo normal. Pakai `getNormalBalance`, `computeBalance`, dan `rollUpBalances` (saldo normal = sisi kategori, dibalik untuk akun kontra). Saldo head dihitung saat dibaca (`loadBalanceContext`), jangan disimpan. Endpoint yang mengembalikan akun harus menyertakan `normalBalance`, `isHead`, dan `isPostable`.
6. **Daftar akun untuk dropdown transaksi** harus menyembunyikan head (filter `level != 'header'` dan `subAccount.0` tidak ada, atau `isPostable`). Laporan yang menjumlahkan akun tidak boleh menghitung head bersama sub akunnya (hitung dari akun yang diposting, tampilkan head sebagai subtotal).
7. **Perubahan data massal** (memindahkan jurnal atau referensi antar akun) dibuat sebagai skrip terpisah dengan dry-run dan `--apply`, bukan di `src/models/migrations/index.js` yang jalan di setiap startup. Contoh: `scripts/migrate-head-accounts.js`.
8. **Test**: letakkan logika akun di file murni tanpa mongoose supaya bisa diuji (Jest 26 tidak memuat mongoose di Node 26), contoh `account.hierarchy.js`. Tambahkan unit test untuk aturan baru. Jangan menjalankan integration test di DB dev.

## Presisi desimal angka uang: WAJIB untuk laporan, export, dan respons API

Jumlah digit desimal angka uang diatur per site di general settings (`GeneralSetting.decimalPrecision`, 0-4, default 2; halaman pengaturan umum di frontend). Semua angka uang di laporan, export (PDF/print/Excel/CSV), dan respons API harus memakai presisi ini lewat helper bersama di `src/utils/money.js`, **bukan angka 2 yang ditulis langsung** (`round2`, `toFixed(2)`, `Math.round(x * 100) / 100`, `minimumFractionDigits: 2`).

1. **Ambil presisi sekali per request** dengan `settingService.getDecimalPrecision(site)` (hanya baca, tidak membuat setting baru), lalu teruskan ke builder. Jangan membaca setting per baris.
2. **Pembulatan**: `roundMoney(value, precision)`; objek datar berisi angka (summary): `roundAll`. Format tampilan PDF/print: `formatMoney(value, precision)`. Excel: `formatSheetMoney(ws, precision)` (SheetJS) atau `excelMoneyFormat(precision)` sebagai `numFmt` (ExcelJS).
3. **Total dari nilai mentah**: jumlahkan saldo/nilai mentah, lalu bulatkan hasilnya saat ditampilkan. Jangan menjumlahkan nilai yang sudah dibulatkan per baris karena total akan bergeser.
4. **Respons laporan menyertakan `precision`** supaya frontend dan export memakai angka yang sama. Builder export membaca `report.precision`.
5. Presisi ini hanya untuk tampilan dan respons. Jangan mengubah cara jurnal dan saldo disimpan.
6. **Test**: builder laporan dan export (`*.calc.js`, `*.export.js`) menerima `precision` dan diuji untuk minimal satu presisi selain 2 (contoh: `tests/unit/utils/reportPrecision.test.js`).
