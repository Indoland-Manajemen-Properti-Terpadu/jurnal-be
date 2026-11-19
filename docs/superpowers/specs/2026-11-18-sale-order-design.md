# Pesanan Penjualan (saleOrder) dan aksi baris Penawaran: design

Tanggal: 2026-11-18. Lanjutan dari `2026-11-18-sale-quote-design.md`. Ukuran: perubahan menengah.

## Maksud

Penawaran yang diterima pelanggan harus bisa dilanjutkan menjadi pesanan penjualan, seperti di referensi (jurnalproapps.vercel.app/#penjualan/tab/orders). Daftar Penawaran dan Pesanan juga mendapat menu Aksi (⋮) per baris seperti referensi.

## Tujuan

- Modul `saleOrder`: API `/v1/sale-orders`, halaman daftar (KPI, tab, menu aksi), form 3 langkah, ubah, dan detail di `AccountingSandbox`.
- **Buat Pesanan** dari penawaran berstatus ACCEPTED: item dan harga disalin, penawaran dan pesanan saling menunjuk.
- Aksi baru di Penawaran: Duplikat, Revisi, Hapus (draf), dan Buat/Lihat Pesanan.
- Permission baru `JP-SALES-ORDER`.

## Bukan tujuan

- **Buat Faktur** dan **Buat Faktur Langsung** (menyentuh modul `sale`, jurnal, piutang): dikerjakan di langkah berikutnya atas keputusan user. Karena itu status COMPLETED dan KPI "Sudah difakturkan" belum terisi.
- **Kirim Ulang Email**: belum ada email untuk penawaran atau pesanan.
- Tidak ada approval, jurnal, stok, atau saldo. Tidak ada cetak PDF dan lampiran untuk pesanan (tidak ada di aksi referensi).

## Pendekatan

Modul `saleOrder` baru yang meniru `saleQuote` (dipilih user lewat pola yang sama untuk penawaran). Logika murni (status, tab, KPI) di `saleOrder.logic.js`; helper Mongoose yang sama dengan penawaran (validasi referensi, hitung total, bersihkan item) dipindah ke satu file bersama `src/modules/sale/saleDocument.common.js`. Helper murni yang sudah ada (`priceQuote`, `resolveDiscount`, `buildUpdateSet`, `isCustomerContact`) tetap di `saleQuote.logic.js` dan dipakai pesanan dari sana. Ditolak: satu modul generik penawaran+pesanan (retur belum diketahui bentuknya), dan menyalin kode penawaran (menggandakan aturan pelanggan dan hitungan total).

## Desain

### Pesanan

**Status:** `DRAFT`, `WAITING_CONFIRMATION` (Menunggu Konfirmasi), `CONFIRMED` (Dikonfirmasi), `COMPLETED` (Selesai, diisi nanti oleh faktur), `CANCELLED`.
- update: DRAFT, WAITING_CONFIRMATION, CONFIRMED (sesuai referensi, Ubah ada di tiga status itu)
- send: DRAFT → WAITING_CONFIRMATION
- confirm: WAITING_CONFIRMATION → CONFIRMED
- cancel (alasan wajib): WAITING_CONFIRMATION, CONFIRMED → CANCELLED
- delete (soft delete): hanya DRAFT
- duplicate: dari status apa pun; hasilnya DRAFT baru bernomor baru, tanggal hari ini.

**Model:** seperti penawaran, dengan `targetDate` (Target selesai, opsional) menggantikan `validUntil`, dan `quote` (ref `SaleQuote`, default null). Tanpa `terms` lampiran. Nomor otomatis tipe `saleOrder` (default `SO-<tahun>-<5 digit>`).

**Tab:** Berjalan = DRAFT + WAITING_CONFIRMATION + CONFIRMED; Selesai = COMPLETED; Dibatalkan = CANCELLED.
**KPI:** menunggu konfirmasi = WAITING_CONFIRMATION; siap difakturkan = CONFIRMED; sudah difakturkan = COMPLETED (jumlah dan nilai); `counts` per tab.

### Buat Pesanan dari penawaran

`POST /v1/sale-orders/from-quote/:quoteId` (hak create pesanan). Syarat: penawaran ACCEPTED dan belum punya pesanan aktif. Dalam satu transaksi: buat pesanan DRAFT dengan data disalin dan dihitung ulang, lalu set `quote.order` lewat update bersyarat (`status: ACCEPTED, order: null`); bila kalah balapan, 409. Pesanan menyimpan `quote`.
- Pesanan dibatalkan atau (draf) dihapus: `quote.order` dikosongkan, tombol Buat Pesanan aktif lagi.
- Void penawaran yang sudah punya pesanan: ditolak 400 (filter update bersyarat `order: null` menutup balapan).

### Aksi baru Penawaran

- `POST /v1/sale-quotes/:id/duplicate` (hak create): salinan DRAFT baru.
- `POST /v1/sale-quotes/:id/revise` (hak update): SENT (termasuk kedaluwarsa) → DRAFT, `sentAt` dikosongkan.
- `DELETE /v1/sale-quotes/:id` (hak delete): soft delete, hanya DRAFT.
- Penawaran menyimpan `order` (ref `SaleOrder`, default null) dan ikut di respons.

### Permission

`MENU.SALES_ORDER = 'JP-SALES-ORDER'`, `parentMenuId: MENU.SALES`, `enabled: ['c','r','u','d']`. create = membuat pesanan (termasuk dari penawaran) dan menduplikat; read = daftar dan detail; update = mengubah, mengirim, dan mengonfirmasi; delete = membatalkan pesanan dan menghapus draf. Role mewarisi dari Sales. Route penawaran baru memakai `JP-SALES-QUOTE`: duplicate = create, revise = update, delete = delete.

### Frontend

- Komponen `RowMenu` (menu ⋮ dengan tutup saat klik di luar) dan dialog alasan/konfirmasi untuk aksi yang butuh. Dipakai di daftar Penawaran dan Pesanan; isi menu per status mengikuti tabel referensi (tanpa Kirim Ulang Email dan Buat Faktur).
- `QuoteForm` digeneralisasi menjadi `SaleDocForm` (prop `kind`: penawaran atau pesanan) agar form pesanan tidak menyalin form penawaran.
- Halaman: `/sales/orders` (daftar), `new`, `[id]`, `[id]/edit`. Tombol aksi di detail penawaran dan pesanan memakai pola `ActionBar` yang sama. Entri ke Pesanan: tombol di header halaman Sales dan Penawaran (sidebar hanya punya satu entri Sales).

## Keputusan saya (bukan dari user)

- Satu penawaran satu pesanan aktif; void penawaran diblokir selama ada pesanan aktif.
- Pesanan DRAFT bisa dihapus, pesanan lain hanya dibatalkan.
- Revisi mengembalikan penawaran ke DRAFT (referensi tidak menjelaskan efeknya).
- Tanpa cetak dan lampiran pada pesanan.
- Nama menu `JP-SALES-ORDER`, path `/v1/sale-orders`, nomor default `SO-<tahun>-<5 digit>`.

## Diserahkan ke pembangun

Teks dialog, tata letak menu aksi, dan susunan komponen form.
