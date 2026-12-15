# Reset penuh site ke kondisi awal

`POST /v1/dev/reset-data` khusus bearer Super Admin bawaan site (`accessRole.isDefault=true`, nama `Super Admin`) atau user legacy `role: superadmin` pada site user login.
Route terdaftar pada `NODE_ENV=development` atau saat `ENABLE_SITE_RESET=true`.
Dev dan staging yang berjalan dengan `NODE_ENV=production` mengaktifkan flag ini pada
`backend.env` masing-masing. Default flag `false`; docs/Swagger tetap tertutup dalam
mode production. Route reset tetap mewajibkan autentikasi, Super Admin, hak menu dan konfirmasi.
Permission terpisah: `JP-SETT-SITE-RESET`, hak `delete`.

```json
{ "confirmation": "RESET SITE" }
```

Body wajib, tidak menerima field lain; query harus kosong. `RESET TRANSACTIONS` ditolak
agar request reset transaksi tidak bisa secara tidak sengaja menghapus master.

Menghapus seluruh transaksi serta master milik site (termasuk COA, kontak, produk,
kategori produk/satuan, metode/termin pembayaran, tax, profil perusahaan, gudang,
departemen, tag, alur approval, pemetaan akun, format nomor, seluruh setting, media
metadata, receipt import akun/jurnal). User lain dan token mereka serta role custom
beserta permission khususnya dihapus. Data soft-delete ikut dihapus.

Identitas site (nama/access key/ID eksternal), superadmin pelaksana beserta tokennya,
katalog global (menu, kategori akun, bank, role default), counter kontak global dan audit
keamanan/reset dipertahankan. Site lain tidak disentuh. File fisik bersama tidak dihapus.
Superadmin pelaksana dilepas dari role custom yang dihapus dan memakai role Super Admin bawaan.

COA lalu produk, kategori/satuan, metode pembayaran, dan mapping bawaan dibuat ulang
melalui initializer yang sama dengan create site. Setting/approval yang dibuat lazy
akan memakai default pada akses pertama, sama seperti site baru. Semua langkah penghapusan,
pembuatan default, dan audit ada dalam satu transaksi; kegagalan seed membatalkan semuanya.

Respons `200`: `{ "code":200, "message":"Data site berhasil dikembalikan ke kondisi awal",
"data": { "site":"<siteId>", "mode":"SITE", "deletedCounts":{}, "defaultsCreated":true } }`.
`400` konfirmasi/site/payload/query invalid, `401` belum login, `403` bukan superadmin/API token,
`404` site tidak ada. MongoDB harus mendukung transaksi. Tidak ada fallback reset sebagian.

`DELETE /v1/settings/transactions` tetap hanya menghapus transaksi dan mempertahankan master.
Keduanya berbeda route, service, permission, dan kata konfirmasi. Reset penuh bukan alias reset transaksi.

Postman All Features > Settings > Dev diperbarui via MCP. Set `allowSiteReset=true` untuk mengizinkan request reset penuh di runner; `allowTransactionReset` tidak mengizinkannya. Snapshot request: `postman/site-factory-reset.mcp.json`.

## Verifikasi koreksi

Basis: `origin/main-backend` pada `9ac7d3f`.

- 79 test terarah lulus: pemisahan route/service/permission/konfirmasi, akses superadmin,
  penghapusan master serta user/role custom, token user, perlindungan actor dan site lain,
  permission yang dipakai role lain, seed ulang, rollback saat delete/seed/audit gagal,
  session serta urutan seed, dan regresi hierarki/default akun.
- Pemeriksaan permission lulus: 497 route. Guard menu pada route development diuji langsung
  karena checker default memakai NODE_ENV=test dan tidak memasang route development.
- ESLint dan Prettier pada file perubahan lulus.
- Seluruh unit: 207 suite lulus, 7 suite gagal; 1924 test lulus, 8 gagal (sebelum penambahan
  satu assertion guard development). Ketujuh suite gagal dijalankan ulang dari arsip bersih
  commit basis dan menghasilkan 8 kegagalan yang sama: export laporan, plugin toJSON/paginate,
  serta stock opname PDF. Lint seluruh repo dan arsip basis sama-sama memiliki 47 error lama.
- Model yang memiliki field site diperiksa terhadap rencana penghapusan. Di luar rencana
  hanya User/AccessRole (ditangani khusus), serta audit keamanan dan reset yang dipertahankan.
- Postman request dibaca ulang: POST /v1/dev/reset-data, confirmation RESET SITE, guard
  allowSiteReset dan contoh respons mode SITE tersimpan.

Tes memakai data tiruan terisolasi dan HTTP lokal. Tidak menjalankan reset ke database
nyata dev/produksi; rollback MongoDB nyata belum diuji. Operasi reset memerlukan replica set
atau cluster MongoDB yang mendukung transaksi, tanpa fallback penghapusan parsial.

## Jika Postman tidak mengirim request

Request reset penuh memiliki pre-request script yang memanggil `pm.execution.skipRequest()`
jika variabel `allowSiteReset` bukan string `true`. Set `allowSiteReset=true` pada environment
Postman yang aktif, gunakan bearer token superadmin, dan body `{"confirmation":"RESET SITE"}`.
Variabel ini tidak mengaktifkan route di server; server dev harus mengaktifkan `ENABLE_SITE_RESET=true`.
Jika route sudah terpasang, permintaan tanpa token mengembalikan 401 (bukan 404).

## Koreksi akses Super Admin (14 Desember 2026)

Super Admin yang dibuat oleh `createSite` memakai `role: user` dengan role akses bawaan
`isDefault: true`, nama `Super Admin`. Guard reset mengikuti helper identitas yang sudah
dipakai pengelolaan hak akses; tidak mengubah role user menjadi superadmin global.
Permission menu tetap wajib. Role custom dengan nama sama dan API token tetap ditolak.
Saat reset penuh, keanggotaan role bawaan dan status aktif actor diperiksa ulang dalam
transaksi, sehingga pencabutan role menggagalkan seluruh reset.

Deploy menjalankan `node scripts/sync-reset-permissions.js` (dry-run) lalu `--apply`.
Skrip hanya menyinkronkan kedua katalog menu reset dan hak delete default Super Admin,
tanpa bergantung pada MIGRATION_VERSION atau menjalankan migration role secara menyeluruh.
Permission bersama tidak diubah; role lain dan user tidak disentuh. Apply atomik dan
idempotent. Dry-run tidak mengimpor model sehingga tidak memicu index/migration otomatis.

Verifikasi lokal pada branch dev: 78 test pada delapan suite reset/seed/permissionRights lulus,
pemeriksa permission lulus 497 route default dan 498 saat ENABLE_SITE_RESET=true,
ESLint file perubahan dan sintaks workflow lulus. Tes menggunakan data tiruan/HTTP lokal;
tidak menjalankan reset pada database dev. Postman MCP diperbarui dengan kontrak akses ini.

## Route staging (14 Desember 2026)

404 pada staging terjadi karena dukungan flag exposure sebelumnya baru berada pada
branch dev. Staging kini memakai dukungan flag yang sama; `ENABLE_SITE_RESET=true`
di `/opt/jurnal-nonprod/staging/backend.env` tetap berlaku setelah deployment berikutnya.
Mode Node tetap production. Konfigurasi environment/compose dicadangkan sebelum diubah.
Healthcheck staging memakai GET `/v1/users/me` dengan status 401 agar tidak terkena
rate limiter login. Proses deploy hanya mengganti backend, tanpa me-recreate MongoDB.

Verifikasi ulang tanpa menghapus data:

```sh
/Users/user/.local/bin/postman collection lint postman/collections/site-reset-safety
/Users/user/.local/bin/postman collection run postman/collections/site-reset-safety --no-report-events
```

Collection ini hanya mengirim POST tanpa token DAN tanpa confirmation (harus 401)
serta GET docs (harus 404). Untuk dev, override `--env-var base_url=https://rgnvn-api.proapps.id`.
Tes lokal exposure mencakup flag nonaktif/aktif pada mode production dan test,
mode development, serta penolakan nilai flag invalid. Tidak menggunakan database dev/staging.
