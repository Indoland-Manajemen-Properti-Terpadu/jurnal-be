# Lock Period & Tutup Buku: panduan untuk tim frontend

Dokumen ini menjelaskan perubahan backend pada fitur periode akuntansi (Lock Period dan Tutup Buku) dan apa yang perlu disesuaikan di frontend production. Backend sudah ada di branch `main-backend` (commit `7e48227`).

Base path: `/v1/accounting-periods`. Autentikasi bearer seperti endpoint lain; site diambil dari token.

## 1. Ringkasan perubahan

| Sebelumnya | Sekarang |
| --- | --- |
| Semua endpoint periode memakai hak menu General Ledger (`JP-GL`). | Memakai menu baru **`JP-GL-PC` "Tutup Buku & Lock Period"** (`create/read/update/delete`). |
| `PATCH` boleh mengubah tanggal, tipe, dan status periode CLOSE. | Periode CLOSE hanya boleh ubah `name` dan `notes`. Field lain ditolak **400**. |
| `DELETE` boleh menghapus periode CLOSE (jurnal penutup tertinggal, buku terbuka). | `DELETE` pada CLOSE ditolak **400**. Gunakan endpoint reopen. |
| Tidak ada cara membuka kembali Tutup Buku. | **`POST /:id/reopen`** membatalkan jurnal penutup lalu membuka periode. |
| `PATCH` periode LOCK tidak mengecek tabrakan tanggal. | Perubahan tanggal atau `isActive: true` dicek ulang, tabrakan menghasilkan **409**. |
| `closedBy` tidak pernah terisi. | `closedBy` terisi untuk CLOSE; ada `reopenedBy` dan `reopenedAt`. |

Yang **tidak** berubah: `GET /`, `POST /`, `GET /check`, `GET /:id`, bentuk body, dan efek kunci tanggal di modul lain (jurnal, penjualan, pembelian, kas kecil).

## 2. Hak akses

Menu id: `JP-GL-PC`. Samakan konstanta `MENU` di frontend dengan backend. Deskripsi dan arti tiap hak untuk matriks Settings > Roles sudah dikirim API menu (`description` dan `actions`), tidak perlu ditulis di frontend.

| Hak | Dipakai untuk |
| --- | --- |
| `create` | Membuat Lock Period atau Tutup Buku |
| `read` | Daftar periode, detail, cek tanggal |
| `update` | Ubah nama/catatan; ubah tanggal dan status Lock Period |
| `delete` | Hapus Lock Period; **Buka Kembali** Tutup Buku |

Default role: Super Admin semua hak; Accountant `create/read/update` (tanpa `delete`, jadi tidak bisa reopen); role lain tidak ada.
`GET /check` juga boleh dipanggil pemegang hak `read` pada `JP-GL`, karena form transaksi memakainya.

**Rollout:** menu baru muncul di matriks role setelah migrasi menu backend berjalan. Role custom tidak otomatis mendapat hak ini; admin harus memberikannya di Settings > Roles. Pengguna dengan hak `JP-GL` saja akan mendapat 403 di halaman ini.

## 3. Tipe periode

- **`LOCK`**: hanya mengunci tanggal transaksi. Tanggal, status, nama bisa diubah; bisa dihapus.
- **`CLOSE`** (Tutup Buku): mengunci tanggal **dan** memposting jurnal penutup (pendapatan dan beban ditutup ke akun Laba Ditahan, `transactionType: CLOSING`). Setelah dibuat hanya `name` dan `notes` yang bisa diubah. Tidak bisa dihapus; hanya bisa dibuka kembali.
- Tabrakan tanggal hanya dicek antar periode bertipe sama yang aktif (LOCK dengan LOCK, CLOSE dengan CLOSE).
- Tutup Buku butuh akun Laba Ditahan di Pengaturan > Mapping Akun (`retained_earnings`). Jika belum ada, `POST` gagal 400 dan tidak ada yang tersimpan.

## 4. Endpoint

Semua respons sukses berbentuk `{ code, message, data }`. Respons error berbentuk `{ code, message }`.

### `GET /` (read)
Query: `type` (`LOCK`|`CLOSE`), `isActive` (`true`|`false`), `sortBy` (default `startDate:desc`), `limit`, `page`.
`data` = `{ results: Period[], page, limit, totalPages, totalResults }`. Di sini `createdBy`, `closedBy`, dan `reopenedBy` berisi objek `{ id, name, email, accessRole }` (atau `null`).

### `POST /` (create), 201
```json
{ "name": "Tutup Buku 2025", "type": "CLOSE", "startDate": "2025-01-01", "endDate": "2025-12-31", "notes": "opsional" }
```
Tanggal berformat `YYYY-MM-DD`. Untuk `CLOSE`, `data.closingJournalId` berisi jurnal penutup (kosong bila tidak ada akun pendapatan/beban yang bersaldo).

### `GET /check?date=YYYY-MM-DD` (read)
`data` = `{ isLocked: boolean, period: Period | null }`.

### `GET /:id` (read)
`data` = satu periode; `createdBy`, `closedBy`, `reopenedBy` berisi `{ id, name, email }` (atau `null`).

### `PATCH /:id` (update)
- CLOSE: hanya `name`, `notes`.
- LOCK: `name`, `notes`, `startDate`, `endDate`, `isActive`. `type` tidak bisa diubah.

### `DELETE /:id` (delete)
Hanya LOCK. CLOSE ditolak 400.

### `POST /:id/reopen` (delete), tanpa body
Membuka kembali Tutup Buku **terakhir**. Dalam satu transaksi: jurnal penutup dibatalkan (void, jurnal pembalik dibuat), kunci dilepas. Periode **tidak dihapus**: tetap ada sebagai riwayat dengan `isActive: false`, `reopenedBy`, `reopenedAt`. `data` = periode dengan `isActive: false`, `reopenedBy`, `reopenedAt`.
Di daftar, periode yang sudah dibuka kembali dikenali dari `reopenedAt` terisi (filter `isActive=false` untuk menampilkannya). Periode itu tidak bisa dihapus atau dibuka lagi (hanya nama dan catatan yang masih bisa diubah); buat Tutup Buku baru bila perlu.
Syarat: tipe CLOSE, masih aktif, dan tidak ada Tutup Buku aktif lain dengan `endDate` lebih baru.

### Bentuk objek `Period`
```json
{
  "id": "…", "name": "Tutup Buku 2025", "type": "CLOSE",
  "startDate": "2025-01-01T00:00:00.000+07:00", "endDate": "2025-12-31T23:59:59.999+07:00",
  "isActive": true, "site": "…", "notes": "",
  "createdBy": "…", "closedBy": "…", "closingJournalId": "…",
  "reopenedBy": null, "reopenedAt": null,
  "createdAt": "…", "updatedAt": "…"
}
```
`startDate` dan `endDate` pada semua respons periode memakai ISO 8601 dengan offset WIB (`+07:00`). Bagian `YYYY-MM-DD` adalah tanggal kalender yang dipilih pengguna dan dapat dipakai untuk input tanggal. Batas penguncian tetap disimpan sebagai instant UTC: misalnya 1 Januari 2025 pukul 00:00 WIB = 31 Desember 2024 pukul 17:00 UTC. Jangan memanggil `toISOString().slice(0, 10)` untuk mengisi form karena itu mengambil tanggal UTC dan memundurkan tanggal awal.

Saat create/update, tetap kirim `YYYY-MM-DD`. Backend memvalidasi format tanpa lebih dulu mengubahnya menjadi tengah malam zona waktu server, lalu menghitung batas hari WIB. Nilai `from`/`to` untuk perubahan `startDate`/`endDate` di `activities[].changes` juga memakai offset WIB. Timestamp kejadian seperti `createdAt`, `performedAt`, `deletedAt`, dan `reopenedAt` tetap timestamp UTC biasa.

Perubahan format respons ini mencegah tanggal mundur saat form dibuka dan disimpan ulang (PRO-84). Data lama yang tanggalnya sudah telanjur berubah karena simpan ulang tetap membutuhkan pemeriksaan dan koreksi tanggal oleh pengguna; backend tidak menebak tanggal aslinya atau menulis ulang riwayat audit.

## 5. Error

| Status | Penyebab | Catatan UI |
| --- | --- | --- |
| 400 | CLOSE diubah selain nama/catatan; CLOSE dihapus; reopen periode yang bukan CLOSE, sudah tidak aktif, atau bukan yang terakhir; `endDate` sebelum `startDate`; Laba Ditahan belum diatur; validasi body. | Tampilkan `message` apa adanya (bahasa Indonesia). Untuk reopen yang bukan terakhir, pesan menyebut periode yang harus dibuka dulu. |
| 403 | Tidak punya hak `JP-GL-PC`. | Sembunyikan tombol dengan `$can`/padanannya, tetap tangani 403. |
| 404 | Periode tidak ditemukan. | Muat ulang daftar. |
| 409 | Tanggal bertabrakan dengan periode aktif bertipe sama. | Tampilkan `message`. |

Transaksi di modul lain yang jatuh di periode terkunci ditolak backend (jurnal 403 dengan nama periode; kas kecil memakai `errorCode: PERIOD_LOCKED`). Tidak ada perubahan di sana.

## 6. Checklist UI

1. Tambah menu id `JP-GL-PC` ke konstanta menu dan batasi halaman dan tombol sesuai tabel hak.
2. Daftar periode: kolom nama, tipe (badge LOCK/CLOSE), rentang tanggal, status aktif, dibuat oleh; filter tipe dan aktif; pagination.
3. Form buat periode. Untuk CLOSE tampilkan peringatan: jurnal penutup akan diposting, tanggal tidak bisa diubah, dan hanya bisa dibuka kembali lewat Buka Kembali.
4. Form edit: untuk CLOSE nonaktifkan semua field kecuali nama dan catatan; untuk LOCK semua field kecuali tipe.
5. Tombol Hapus hanya untuk LOCK. Tombol **Buka Kembali** hanya untuk baris CLOSE aktif dengan `endDate` terbesar, dengan dialog konfirmasi yang menjelaskan bahwa jurnal penutup dibatalkan dan transaksi di rentang itu bisa diubah lagi. Backend tetap memvalidasi.
6. Tampilkan error 400/403/404/409 dari `message`.
7. Jangan memakai `DELETE` atau `PATCH isActive` untuk membuka CLOSE; keduanya ditolak.

## 7. Contoh alur uji manual

1. Buat LOCK `2026-01-01`–`2026-01-31` → 201. `GET /check?date=2026-01-15` → `isLocked: true`.
2. Buat LOCK lain yang beririsan → 409.
3. `PATCH` LOCK dengan `endDate` baru → 200; yang bertabrakan → 409.
4. Buat CLOSE `2025-01-01`–`2025-12-31` → 201 dengan `closingJournalId`.
5. `PATCH` CLOSE dengan `endDate` → 400; dengan `notes` → 200.
6. `DELETE` CLOSE → 400.
7. Login sebagai Accountant: `POST /:id/reopen` → 403.
8. Login sebagai Super Admin: `POST /:id/reopen` → 200, periode `isActive: false`, jurnal penutup berstatus VOID.

Koleksi Postman (workspace Accounting, koleksi "All Features", folder Accounting Period) sudah memuat semua request di atas.

## 8. Belum dicakup (rencana lanjutan)

Periode CLOSE belum wajib berurutan atau tanpa celah, dan perhitungan penutupan masih dari awal data sampai `endDate` (bukan dari `startDate`). Hindari membuat UI yang mengandaikan urutan; backend belum menjaganya.
