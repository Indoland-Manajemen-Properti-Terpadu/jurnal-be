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
