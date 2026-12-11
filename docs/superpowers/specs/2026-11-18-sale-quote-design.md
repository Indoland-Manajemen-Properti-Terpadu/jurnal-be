# Penawaran Penjualan (saleQuote): design

Tanggal: 2026-11-18. Ukuran: perubahan menengah (satu modul backend + halaman frontend), jadi design doc singkat.

## Maksud

Menu Penjualan di referensi (jurnalproapps.vercel.app/#penjualan) punya Penawaran, Pesanan, Retur, dan Piutang yang belum ada di sistem ini. Penawaran dikerjakan pertama atas permintaan user. Penawaran adalah harga yang diajukan ke pelanggan sebelum ada kesepakatan. Yang diterima nantinya dilanjutkan menjadi pesanan penjualan (modul terpisah, belum dibangun).

## Tujuan

- API `/v1/sale-quotes` di `jurnal-be`: buat, ubah, lihat, daftar (filter status, pencarian, tanggal), kirim, tandai diterima/ditolak, void, cetak, lampiran.
- Halaman di `AccountingSandbox` (`src/routes/(app)/sales/quotes/`): daftar dengan KPI dan tab (Berjalan, Diterima, Selesai), form 3 langkah, halaman detail. Meniru referensi.
- Permission baru sesuai `CLAUDE.md`.

## Bukan tujuan

- Tidak ada approval, tidak ada jurnal, tidak menyentuh akun, stok, atau saldo.
- Tidak ada tombol "jadikan pesanan" sekarang. Link penawaran ke pesanan menyusul bersama modul Pesanan.
- Tidak ada cron kedaluwarsa. EXPIRED dihitung saat dibaca.
- Tidak mengubah modul `sale`, `salePayment`, atau purchase.

## Anti-goal

Penawaran tidak boleh mengubah laporan faktur, piutang, atau jurnal. Angka total penawaran harus sama dengan faktur dari item yang sama (alasan memakai `computeSaleTotals`).

## Pendekatan (dipilih: A)

- **A. Modul baru `saleQuote`, meniru `purchaseOrder`** (dipilih user): terpisah dari `sale.service.js` (2000 baris), memakai ulang `computeSaleTotals` dari `sale.calc.js`.
- B. Modul generik dokumen penjualan: ditolak, bentuk Pesanan dan Retur belum diketahui, retur punya jurnal sedangkan penawaran tidak.
- C. Field `type` di model `Sale`: ditolak, mencampur penawaran dengan logika jurnal, pembayaran, dan laporan faktur.

## Desain

### Backend `src/modules/saleQuote/`

File mengikuti pola `purchaseOrder`: `saleQuote.{constant,model,validations,service,controller,routes}.js` dan `index.js`; rute didaftarkan di router utama.

**Status** (`QUOTE_STATUS`): `DRAFT`, `SENT` (Menunggu Jawaban), `ACCEPTED`, `REJECTED`, `VOID`. Status tampilan `EXPIRED` = `SENT` dengan `validUntil` lewat hari ini (zona Asia/Jakarta), dihitung di service saat dibaca, tidak disimpan.

Transisi:
- DRAFT → SENT (`/send`), DRAFT/SENT bisa diubah (PUT) hanya saat DRAFT.
- SENT → ACCEPTED (`/accept`) atau REJECTED (`/reject`, dengan alasan). SENT yang sudah EXPIRED tidak bisa di-accept.
- DRAFT/SENT/ACCEPTED → VOID (`/void`, alasan wajib). Pemblokiran void untuk ACCEPTED yang sudah punya pesanan ditambahkan di modul Pesanan.

**Model** (field utama): `site`, `transactionNumber` (unik per site), `transactionDate`, `validUntil` (wajib), `customer` (Contact), `paymentTerm`, `unit/tower` dan `customerRefNumber` (sama dengan faktur), `items[]` (`product`, `description`, `quantity`, `unitPrice`, `tax`, `taxAmount`, `discountAmount`, `amount`), `isPriceIncludeTax`, `subtotal`, `discountType/Value/Amount`, `taxAmount`, `total`, `withholding*` bila faktur memakainya (ikuti `sale.model.js`), `terms`, `memo`, `attachments`, `status`, `sentAt`, `acceptedAt`, `rejectedAt`, `rejectReason`, `voidReason`, `createdBy`, `updatedBy`, soft delete seperti `purchaseOrder`.

Index: `{site, transactionNumber}` unik; `{site, status, transactionDate}`; `{site, customer}`.

**Hitungan:** `computeSaleTotals` dengan presisi dari `settingService.getDecimalPrecision(site)` (sekali per request). Total dijumlahkan dari nilai mentah. Respons menyertakan `precision`.

**Nomor:** generalisasi `generatePurchaseNumber` agar bisa dipakai tipe `saleQuote` (tipe baru di enum `NumberFormat.type`, default `PNW/<tahun>/<bulan>/<4 digit>` (reset tiap bulan, diputuskan 19 Nov 2026), atau format aktif dari Settings > Penomoran Dokumen). Generator tetap atomik. Cara generalisasi (parameter prefix vs file baru) diserahkan ke pembangun, asal tidak menggandakan logika atomiknya.

**Ringkasan daftar (KPI):** endpoint daftar mengembalikan juga `summary`: total menunggu jawaban (SENT belum EXPIRED), total diterima, tingkat konversi = ACCEPTED ÷ (ACCEPTED + REJECTED + EXPIRED). Definisi "selesai" ini keputusan saya; referensi tidak menjelaskannya.

**Tab:** Berjalan = DRAFT + SENT (belum expired), Diterima = ACCEPTED, Selesai = REJECTED + EXPIRED + VOID.

### Permission (wajib per `CLAUDE.md`)

1. `MENU.SALES_QUOTE: 'JP-SALES-QUOTE'` di `src/constant/roles.js`.
2. Katalog di `menu.migration.js`: `parentMenuId: MENU.SALES`, `description` awam, `actions` konkret (membuat penawaran; melihat daftar dan detail; mengubah, mengirim, dan menandai diterima/ditolak; membatalkan/void penawaran), `enabled: ['c','r','u','d']` (semuanya dipakai route).
3. Role default di `menuAccessRolePermission.migration.js`: role yang sekarang punya `MENU.SALES` mendapat hak yang sama atas menu baru. Perlu dicek, sub menu mewarisi parent kecuali disebut sendiri.
4. Route: `POST /` create; `GET` read; `PUT` update; `/send`, `/accept`, `/reject` update; `/void` delete; lampiran update; print read. Semua `auth()` + `menuAccess(MENU.SALES_QUOTE, ...)`.
5. Verifikasi: `npm run check:permissions` dan unit test.

### Frontend `AccountingSandbox`

Halaman di `src/routes/(app)/sales/quotes/` (daftar, `new`, `[id]`, `[id]/edit`) memakai komponen, `apiClient`, dan gaya yang sama dengan halaman `sales` dan `purchase/orders` yang sudah ada. Tombol dan menu dibatasi `$can('JP-SALES-QUOTE', flag)`. Error 403 ditampilkan jelas. Entri menu sidebar "Penawaran" ditambahkan di bawah Penjualan.

### Test

Unit test tanpa mongoose (Jest 26 tidak memuat mongoose di Node 26): transisi status dan EXPIRED, hitungan KPI dan konversi, total sama dengan `computeSaleTotals`, minimal satu presisi selain 2. Tidak menjalankan integration test di DB dev.

## Kendala

- Ikuti `agent.instructions.md` (struktur, ESLint, format respons, transaksi Mongoose).
- Angka uang lewat `src/utils/money.js`, tanpa angka 2 yang ditulis langsung.
- Hanya untuk site milik user (semua query memfilter `site`).

## Keputusan saya (bukan dari user)

- Status dan transisi di atas, termasuk EXPIRED yang dihitung saat dibaca.
- Definisi tingkat konversi dan isi tab "Selesai".
- Nama menu `JP-SALES-QUOTE` dan path `/v1/sale-quotes`.
- Tidak ada approval.

## Diserahkan ke pembangun

Detail field withholding, bentuk persis respons print, cara generalisasi generator nomor, susunan komponen form 3 langkah.
