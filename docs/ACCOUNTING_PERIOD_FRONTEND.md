# Tutup Buku & Lock Period: panduan frontend

Base path: `/v1/accounting-periods`. Respons dibungkus `{ code, message, data }`. Site diambil dari token.

## Hak akses (menu `JP-GL-PC`, "Tutup Buku & Lock Period")
| Hak | Dipakai untuk |
| --- | --- |
| `create` | Membuat Lock Period / Tutup Buku |
| `read` | Daftar periode, cek tanggal |
| `update` | Ubah nama/catatan; ubah tanggal & status Lock Period |
| `delete` | Hapus Lock Period; **Buka Kembali** Tutup Buku |

Default: Super Admin semua hak; Accountant `create/read/update` (tanpa `delete`). Tombol di UI dibatasi `$can('JP-GL-PC', flag)`; backend tetap menjawab 403 `Forbidden Access Role`.
`GET /check` juga boleh untuk pemilik hak `read` menu `JP-GL`.

## Tipe periode
- `LOCK`: hanya mengunci tanggal transaksi. Bisa diubah tanggal/status dan dihapus.
- `CLOSE`: mengunci tanggal **dan** memposting jurnal penutup (pendapatan/beban ke Laba Ditahan, `transactionType: CLOSING`). Tanggal, tipe, dan status tidak bisa diubah; hanya `name` dan `notes`. Tidak bisa dihapus, hanya dibuka kembali.

## Endpoint
| Method | Path | Hak | Keterangan |
| --- | --- | --- | --- |
| GET | `/` | read | Query: `type` (LOCK/CLOSE), `isActive`, `sortBy` (default `startDate:desc`), `limit`, `page`. |
| POST | `/` | create | Body: `name`, `type`, `startDate`, `endDate` (`YYYY-MM-DD`), `notes?`. 201. CLOSE gagal 400 bila akun Laba Ditahan belum diatur di Pengaturan > Mapping Akun. |
| GET | `/check?date=YYYY-MM-DD` | read | `{ isLocked, period }`. |
| GET | `/:id` | read | Detail. |
| PATCH | `/:id` | update | CLOSE: `name`, `notes`. LOCK: juga `startDate`, `endDate`, `isActive`. |
| DELETE | `/:id` | delete | Hanya LOCK. CLOSE ditolak 400. |
| POST | `/:id/reopen` | delete | Buka kembali Tutup Buku **terakhir**: jurnal penutup di-void (jurnal pembalik dibuat), periode dilepas dan dihapus. |

Field periode: `id, name, type, startDate, endDate, isActive, closedBy, closingJournalId, reopenedBy, reopenedAt, notes, createdBy, createdAt`.

## Error yang perlu ditampilkan
| Status | Kapan |
| --- | --- |
| 400 | Aturan periode: CLOSE hanya bisa ubah nama/catatan; CLOSE tidak bisa dihapus; reopen periode lama (pesan menyebut periode yang harus dibuka dulu); end date sebelum start date; Laba Ditahan belum diatur. |
| 403 | Tidak punya hak menu. |
| 404 | Periode tidak ditemukan. |
| 409 | Rentang tanggal bertabrakan dengan periode aktif bertipe sama. |

Tampilkan `message` dari API apa adanya (sudah berbahasa Indonesia).

## Saran UI
- Tombol "Buka Kembali" hanya untuk baris CLOSE aktif dengan `endDate` terbesar; baris lain disembunyikan/dinonaktifkan. Backend tetap memvalidasi.
- Dialog konfirmasi Tutup Buku: jelaskan bahwa jurnal penutup akan diposting dan tanggal tidak bisa diubah.
- Dialog Buka Kembali: jelaskan bahwa jurnal penutup dibatalkan dan transaksi di rentang itu bisa diubah lagi.
