# API Faktur Penjualan: catatan untuk frontend

Semua path di bawah `/v1/sales`. Respons memakai bentuk `{ code, message, data }`.

## Daftar faktur: `GET /v1/sales`

| Query | Keterangan |
|---|---|
| `page`, `limit` | Halaman (default 1) dan jumlah per halaman (default 10, maks 100) |
| `search` | Nomor faktur, nomor referensi customer, atau nama customer |
| `customer` | Id customer. **`customerId` diterima sebagai alias**; nama resmi tetap `customer`. Berlaku juga di `/status-counts` |
| `paymentStatus` | Satu kode atau beberapa dipisah koma, mis. `UNPAID,OVERDUE` |
| `excludeDraft` | `true` membuang draft |
| `startDate`, `endDate` | Rentang tanggal transaksi (hari penuh) |
| `sortBy`, `sortOrder` | Default `transactionDate`, `desc` |

Kode `paymentStatus`:

| Kode | Label | Arti |
|---|---|---|
| `DRAFT` | Draft | Belum diterbitkan |
| `UNPAID` | Belum Lunas | Masih ada sisa, belum lewat jatuh tempo |
| `OVERDUE` | Jatuh Tempo | Masih ada sisa, sudah lewat jatuh tempo (termasuk yang dibayar sebagian) |
| `PAID` | Lunas | Sisa 0 |
| `VOID` | Void | Dibatalkan |
| `PARTIAL_PAID` | Dibayar Sebagian | Masih ada sisa **dan** sudah ada pembayaran. Hanya filter: tumpang tindih dengan `UNPAID` / `OVERDUE` |
| `RETURNED` | Diretur | Punya retur yang sudah terbit (juga retur yang menjadi saldo kredit). Hanya filter: tumpang tindih dengan status lain |

`displayStatus` di setiap faktur tetap satu dari lima status pertama. Untuk badge "Dibayar sebagian" dan "Diretur" pakai flag di setiap faktur:

- `isPartiallyPaid`: boolean
- `hasReturn`: boolean

`GET /v1/sales/status-counts` mengembalikan juga `PARTIAL_PAID` dan `RETURNED`. Keduanya tidak ikut dijumlahkan ke `sent` dan `all`.

### Tanggal bayar (PRO-178)

Setiap baris `data.data[]` pada `GET /v1/sales` dan `GET /v1/sales/customer/:customerId` membawa
`paymentDate`: tanggal pembayaran terakhir yang masih aktif, dalam ISO 8601, atau `null` bila tidak ada pembayaran aktif.
Contoh: `"paymentDate": "2026-12-18T03:00:00.000Z"`.

- Berlaku untuk pembayaran lunas maupun sebagian; bila ada beberapa pembayaran, dipakai tanggal bayar terbesar,
  bukan waktu pencatatan atau persetujuan.
- Pembayaran dari ProApps memakai `paymentDate` yang dikirim melalui alur sinkronisasi pembayaran yang sudah ada.
  Untuk jalur pending change, tanggal tampil setelah pembayaran disetujui dan tercatat; permintaan yang masih menunggu
  atau ditolak belum dianggap pembayaran.
- Pembayaran yang dihapus/dibatalkan tidak ikut. Jika pembayaran terakhir dibatalkan, tanggal kembali ke pembayaran
  aktif sebelumnya; jika semuanya dibatalkan, menjadi `null`.
- Status lunas karena retur/saldo kredit saja tidak menghasilkan tanggal bayar. Data lama memakai riwayat pembayaran
  yang sudah tersimpan; tanggal tidak ditebak dari `updatedAt` atau tanggal faktur.

Frontend: tambahkan kolom **Tanggal Bayar** dengan nilai `paymentDate` sesuai format tanggal aplikasi; tampilkan `—`
untuk `null`. Gunakan field ini langsung agar FE tidak perlu meminta riwayat pembayaran per baris.

## Aksi per faktur

Setiap faktur membawa aturan tombolnya, jangan disalin ke frontend:

| Field | Arti |
|---|---|
| `canEdit`, `canDelete` | Boleh ubah / hapus (hapus hanya draft tanpa pembayaran) |
| `canVoid` | Boleh di-void |
| `voidBlockedReason` | Alasan bila `canVoid` false (sudah void, draft, sudah ada pembayaran, atau punya retur terbit); `null` bila boleh. Server tetap menolak dengan 400 bila dipaksa |

## Tagihan rutin massal: `POST /v1/sales/bulk-recurring`

Butuh hak Create pada menu Sales. Membuat satu faktur **draf** per customer untuk charge (produk) dan periode yang sama.

Body:

```json
{
  "product": "<id produk>",
  "period": "Januari 2027",
  "transactionDate": "2027-01-01",
  "dueDate": "2027-01-31",
  "unitPrice": 250000,
  "customers": ["<id customer>", "<id customer>"]
}
```

`period` opsional (maks 40 karakter, tampil di deskripsi baris). `customers` 1 sampai 200 id, tanpa duplikat. `dueDate` tidak boleh sebelum `transactionDate`.

Respons `201`, `data`:

```json
{
  "summary": { "created": 1, "skipped": 1, "failed": 1 },
  "results": [
    { "customer": "<id>", "name": "PT A", "status": "created", "saleId": "<id>", "transactionNumber": "INV-0012" },
    { "customer": "<id>", "name": "PT B", "status": "skipped", "message": "Sudah ditagih untuk periode Januari 2027" },
    { "customer": "<id>", "name": "<id>", "status": "failed", "message": "Pelanggan tidak ditemukan" }
  ]
}
```

- `created`: faktur draf dibuat; `saleId` dan `transactionNumber` terisi.
- `skipped`: customer sudah ditagih untuk produk dan periode itu (hanya dicek bila `period` diisi).
- `failed`: customer tidak ditemukan, atau faktur gagal dibuat; alasannya di `message`.
- Request tetap `201` walau ada yang `failed`; cek `summary.failed`. Error 400 hanya untuk produk yang tidak ada atau tidak dijual.

## Error

Respons error berbentuk `{ code, message }`. `stack` hanya ikut bila server berjalan dengan `NODE_ENV=development`; di produksi tidak pernah ada. Image Docker sekarang mengunci `NODE_ENV=production`.

## Pesanan penjualan: `/v1/sale-orders`

| Endpoint | Hak | Keterangan |
|---|---|---|
| `GET /:id/print` | Read | PDF pesanan (`application/pdf`, nama file `pesanan-SO-2026-11-0002.pdf`) |
| `POST /:id/send` | Update | Draf menjadi `WAITING_CONFIRMATION`. Body opsional `{ emails: [..], message }` |
| `POST /:id/resend` | Update | Kirim ulang email pesanan yang sudah dikirim. Body opsional `{ emails, message }` |

**Kirim dengan email (`send`).** Tanpa `emails`, hanya status yang berubah. Dengan `emails` (maks 10), pesanan dikirim bersama PDF-nya. Email adalah usaha terbaik: status sudah berubah, jadi bila email gagal respons tetap 200 dengan `emailSent: false` dan `emailError`; bila berhasil `emailSent: true` dan `emailRecipients`. Bila server email belum dikonfigurasi, request ditolak 503 sebelum status berubah. `message` hanya mengganti "Pesan di Pesanan" bila diisi.

**Kirim ulang (`resend`).** Hanya untuk pesanan `WAITING_CONFIRMATION`, `CONFIRMED`, atau `COMPLETED`. Penerima: `emails` di body, kalau tidak ada alamat yang tersimpan di pesanan, kalau tidak ada email kontak pelanggan. Di sini email adalah tujuan utama, jadi kegagalan adalah error: 400 (alamat ditolak atau tidak ada penerima), 502 (server email menolak), 503 (SMTP belum dikonfigurasi), 429 (jeda 30 detik antar pengiriman, pesan menyebut sisa detik).

**Field respons pesanan**

| Field | Arti |
|---|---|
| `displayStatus` | Sama dengan `status` (`DRAFT`, `WAITING_CONFIRMATION`, `CONFIRMED`, `COMPLETED`, `CANCELLED`). Pesanan tidak punya status turunan; field ini ada supaya semua dokumen penjualan membaca status dari field yang sama |
| `quote`, `sale` | Di daftar dan detail berbentuk `{ id, transactionNumber }`, atau `null` bila tidak ada tautan. Bila dokumen tertaut sudah dihapus, `transactionNumber` bernilai `null`. Bentuknya sama di semua respons pesanan (daftar, detail, dan hasil aksi seperti send, confirm, cancel), jadi hasil aksi bisa langsung menggantikan data di halaman |
| `emails` | Alamat terakhir yang dipakai untuk mengirim |

Penawaran punya bentuk yang sama untuk `order`: `{ id, transactionNumber }` di semua respons penawaran.

## Format nomor

Nomor default (bila site tidak punya format sendiri di Pengaturan > Penomoran Dokumen):

| Dokumen | Format | Reset |
|---|---|---|
| Penawaran | `PNW/2026/11/0001` | Tiap bulan |
| Pesanan | `SO/2026/11/0001` | Tiap bulan |
| Retur penjualan | `PRO/RTR/202611/00001` (tahun dan bulan menyatu, 5 digit) | Tiap bulan |
| Dokumen pembelian | `PO/2026/00001`, `PR/`, `GR/`, `BILL/`, `PV/`, `RET/` | Tiap tahun |

Nomor memuat `/`, jadi jangan dipakai mentah sebagai nama file atau bagian path URL.

## Retur penjualan: `/v1/sale-returns`

| Endpoint | Hak | Keterangan |
|---|---|---|
| `GET /:id/print` | Read | PDF retur (`application/pdf`, nama file `retur-PRO-RTR-202611-00001.pdf`): pelanggan, faktur, alasan, penyelesaian, status, item, total, dan pembagian potong tagihan dan kredit pelanggan |

**Riwayat aktivitas.** `GET /:id` (detail) membawa `activities`, urut dari yang terlama:

```json
[
  { "type": "CREATED", "label": "Dibuat", "at": "2026-11-01T01:00:00Z", "by": { "id": "u1", "name": "Rina" } },
  { "type": "POSTED", "label": "Diterbitkan", "at": "...", "by": { "id": "u2", "name": "Dewi" } },
  { "type": "CREDIT_APPLIED", "label": "Kredit dipakai", "at": "...", "by": { "id": "u2", "name": "Dewi" },
    "amount": 500, "saleNumber": "INV-9", "voided": true },
  { "type": "CREDIT_UNAPPLIED", "label": "Pemakaian kredit dibatalkan", "at": "...", "by": { "id": "u1", "name": "Rina" },
    "amount": 500, "saleNumber": "INV-9" },
  { "type": "REFUNDED", "label": "Dana dikembalikan", "at": "...", "by": { }, "amount": 100 },
  { "type": "VOIDED", "label": "Dibatalkan", "at": "...", "by": { }, "reason": "Salah faktur" }
]
```

- `by` adalah `{ id, name }`, atau `null` bila pelakunya tidak tercatat. `type` yang mungkin: `CREATED`, `POSTED`, `CREDIT_APPLIED`, `CREDIT_UNAPPLIED`, `REFUNDED`, `VOIDED`.
- `at` untuk `CREDIT_APPLIED` adalah tanggal pemakaian yang dipilih pengguna, bukan jam kliknya.
- Pembatalan pemakaian kredit baru tercatat pelaku dan waktunya mulai dari pemakaian yang dibatalkan sesudah perubahan ini. Pemakaian lama yang sudah dibatalkan tampil sebagai `CREDIT_APPLIED` dengan `voided: true`, tanpa baris pembatalan.
- **Batal refund tidak meninggalkan jejak**: data refund dikosongkan saat dibatalkan, jadi `REFUNDED` hilang dari riwayat. Perlu perubahan tersendiri bila itu harus tampil.
- Daftar (`GET /`) tidak membawa `activities`.

**Refund tunai (`POST /:id/refund`).** Butuh akun kas/bank yang bisa diposting (bukan akun induk) dan pemetaan akun "Kelebihan Pembayaran Pelanggan" (`sales_overpayment`) terisi; tanpa itu 400. Jurnalnya: debit kredit pelanggan, kredit akun kas/bank. Jumlah yang dikembalikan selalu seluruh sisa kredit.

**Stok.** Retur penjualan belum mengembalikan stok atau persediaan; modul stok masih tahap awal.
