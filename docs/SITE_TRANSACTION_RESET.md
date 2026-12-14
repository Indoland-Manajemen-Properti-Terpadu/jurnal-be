# Reset transaksi site

`DELETE /v1/settings/transactions` dengan bearer token Super Admin bawaan site (`accessRole.isDefault=true`, nama `Super Admin`) atau user legacy `role: superadmin`.
Permission: `JP-SETT-RESET`, hak `delete`. Hak menu saja tidak cukup bagi role lain.
`x-api-token` tidak diperbolehkan. Site selalu berasal dari `req.user.site` yang dibaca oleh autentikasi,
bukan dari body, query, URL, atau header site.

```json
{ "confirmation": "RESET TRANSACTIONS" }
```

Body wajib dan tidak menerima field lain. Query harus kosong. Frontend menampilkan nama site aktif,
peringatan penghapusan permanen, daftar data yang dipertahankan, dan input konfirmasi tersebut.
Tombol hanya tampil bila user Super Admin bawaan site atau legacy `superadmin`, serta `$can('JP-SETT-RESET', 'd')`.
Setelah sukses, kosongkan cache data transaksi dan notifikasi, lalu muat ulang halaman.

Respons `200`: `{ "code": 200, "message": "Data transaksi site berhasil direset", "data":
{ "site": "<siteId>", "deletedCounts": { "sales": 0 }, "accountsReset": 0, "numberFormatsReset": 0 } }`.
`deletedCounts` memuat jumlah per koleksi yang benar-benar dihapus, termasuk data soft-delete.
`400`: konfirmasi tidak cocok, payload/query lain, atau site user tidak valid.
`401`: belum login. `403`: bukan superadmin/token API. `404`: site tidak ditemukan.
Kegagalan database membatalkan seluruh transaksi; tidak ada fallback penghapusan sebagian.
MongoDB harus mendukung transaksi (replica set/sharded cluster).

Dihapus: pembelian lengkap dan aktivitasnya, penjualan lengkap, biaya dan pembayaran,
jurnal/detail/audit/nomornya, pending changes, aset dan berita acara, anggaran beserta revisi,
saldo awal beserta log publish, rekonsiliasi bank, periode terkunci/tutup buku, kas kecil beserta
kasbon dan dokumen turunannya, stok/saldo/mutasi/transfer/opname, notifikasi, receipt import jurnal,
dan kunci idempotensi transaksi. Counter transaksi dan berita acara direset per site.

Dipertahankan: akun/hierarki/akses/arsipnya (amount/debit/credit menjadi 0, journals dikosongkan,
isLocked akibat posting dilepas), kontak/grup/counter kontak, produk/kategori/satuan, profil perusahaan,
alur persetujuan/grant, metode/termin pembayaran, user/token login, role/hak akses/audit RBAC,
pajak, pemetaan akun, gudang/minimum stok/audit master gudang, departemen, tag, pengaturan umum
serta pengaturan pending changes. Format penomoran dipertahankan dan currentNumber dikembalikan
ke startNumber. Media/file master dipertahankan; tidak ada penghapusan file fisik bersama.
Receipt import akun dipertahankan karena akun tetap ada. Riwayat reset disimpan untuk audit.

`POST /v1/dev/reset-data` adalah reset **penuh** yang terpisah: menghapus master serta user lain/role custom dan membuat ulang default site. Memerlukan permission `JP-SETT-SITE-RESET` dan konfirmasi `RESET SITE`. Detail: [SITE_FACTORY_RESET.md](SITE_FACTORY_RESET.md).

Pengujian memakai data tiruan terisolasi, tidak menjalankan reset terhadap DB dev/produksi.

## Artefak dan verifikasi

Postman MCP: koleksi **All Features**, folder **Settings**, request `Reset transaksi site (superadmin only)`.
Snapshot request dan ID resource tersimpan di `postman/site-transaction-reset.mcp.json`.
Request berbahaya dilewati secara default oleh pre-request script; set variabel
`allowTransactionReset=true` hanya untuk site uji yang memang boleh dikosongkan.
Contoh respons bukan bukti penghapusan data nyata.

Perubahan menu mengikuti migrasi menu/role saat deployment. Pada production, gunakan
`MIGRATION_VERSION` baru sesuai prosedur deployment agar katalog dan role default tersinkron.
User frontend perlu memuat ulang permission setelah deployment backend.
