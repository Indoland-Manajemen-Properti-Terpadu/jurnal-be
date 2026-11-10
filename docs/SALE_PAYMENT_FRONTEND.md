# Pembayaran Piutang (Sale Payment) dan Export Jurnal: panduan frontend

Semua endpoint di bawah `/api/v1`, header `Authorization: Bearer <token>` dan `x-site-id`.

## 1. Daftar pembayaran piutang

`GET /sale-payments` (hak `JP-SALES` read)

Query: `page`, `limit` (maks 100), `search`, `sale` (id / externalId / nomor invoice), `customer`, `paymentMethod`, `depositAccount`, `startDate`, `endDate`, `hasOverpayment` (`true` = hanya yang ada kelebihan bayar, `false` = tanpa), `sortBy` (`paymentDate` default, `createdAt`, `transactionNumber`, `amount`, `dueDate`, `overpaymentAmount`), `sortOrder`.

Respons dibungkus envelope API, jadi isinya ada di `data`: `{ data: { data: [...], pagination: { total, page, limit, totalPages } } }` (pakai `res.data.data` dan `res.data.pagination`). Tiap baris memuat `amount` (total uang diterima), `overpaymentAmount` (bagian yang melebihi invoice, 0 bila pas/kurang), `items[]`, `lateFeeAmount`, serta `sale` (nomor invoice, status, customer).

## 2. Form "Terima Pembayaran"

`POST /sale-payments` (hak `JP-SALES` create). Body utama: `sale`, `paymentDate`, `amount`, `paymentMethod` / `depositAccount`, `memo`, `tags`, `items`, `lateFeeAmount`, `autoAllocate`.

Data invoice yang dipakai form (`GET /sales/:id`): `remainingAmount`, `outstandingLateFee`, dan per item `items[].id` (identitas item), `items[].outstandingAmount` (sisa tagihan item), serta `items[].product.name`. `external_code` produk **tidak** perlu: tidak semua produk punya (hanya produk dari proapps).

Bandingkan `amount` dengan `sale.remainingAmount`:

| Kondisi | Yang dikirim | Hasil |
| --- | --- | --- |
| `amount` = sisa | tanpa `items` | Lunas, dibagi proporsional ke item |
| `amount` > sisa | tanpa `items` | Lunas. Selisih otomatis dijurnal ke akun mapping **Kelebihan Pembayaran Pelanggan** (`sales_overpayment`, default 2-40005). Respons memuat `overpaymentAmount` |
| `amount` < sisa | `items[]` + `lateFeeAmount` **atau** `autoAllocate: true` | Pembayaran sebagian (status `PARTIAL_PAID`) |

### Kelebihan bayar (amount > sisa)
- Tampilkan banner: "Kelebihan Rp X akan dicatat ke akun {nama akun}". Nama akun dari `GET /settings/account-mappings` (key `sales_overpayment`).
- Jika mapping belum diisi, backend menjawab 400 "Pemetaan akun Kelebihan Pembayaran Pelanggan belum diatur". Tampilkan pesan itu dengan tautan ke Pengaturan > Pemetaan Akun.
- Invoice tetap `PAID` dengan `paidAmount` sama dengan total invoice; kelebihan bukan bagian dari invoice.
- Menghapus pembayaran ikut membalik jurnal kelebihan bayar.

### Kurang bayar (amount < sisa): alokasi ke produk
Backend mewajibkan jumlah yang dibayar dialokasikan. Ada dua cara, sediakan keduanya:

1. **Manual**: tabel satu baris per item invoice (nama produk, `outstandingAmount`, input nominal) ditambah satu baris denda (maks `outstandingLateFee`).
   - Kirim `items: [{ saleItem, amount }]` dan `lateFeeAmount`, dengan `saleItem` = `items[].id` dari invoice. Berlaku untuk semua produk, termasuk yang tanpa kode. `productExternalCode` tetap diterima sebagai alternatif (jalur proapps); tiap baris wajib punya salah satunya, `saleItem` diutamakan bila keduanya ada.
   - Syarat yang divalidasi backend (error 400, tampilkan inline di baris terkait):
     - jumlah semua `items.amount` + `lateFeeAmount` harus sama dengan `amount`;
     - `amount` per item tidak boleh melebihi `outstandingAmount` item itu;
     - satu item invoice tidak boleh muncul dua kali (dua baris invoice dengan produk yang sama boleh, asal `saleItem`-nya berbeda);
     - `lateFeeAmount` tidak boleh melebihi sisa denda.
   - Di UI: tampilkan "belum teralokasi Rp Y" (= `amount` - total alokasi) dan nonaktifkan tombol simpan sampai 0. Tombol "isi sisa" per baris mengisi `min(outstandingAmount, belum teralokasi)`.
2. **Otomatis**: tombol "Alokasikan otomatis" mengirim `autoAllocate: true` tanpa `items`. Urutan prioritas backend: listrik (`electric_utility`), air (`water_utility`), IPL SC (`ipl_sc`), IPL SF (`ipl_sf`), item lain, terakhir denda. Tampilkan urutan ini sebagai keterangan, dan setelah simpan tampilkan hasil alokasi dari `items` di respons.

Catatan: `autoAllocate` hanya berlaku untuk pembayaran sebagian. Untuk `amount` >= sisa, field ini diabaikan.

### Jalur pembayaran eksternal (`/sale-payments/external`)
Memakai aturan yang sama: kelebihan bayar diterima dan dijurnal saat disetujui lewat pending change. Alokasi cicilan (`/external/allocate`) tidak berubah.

## 3. Export daftar jurnal

Tiga route terpisah (hak `JP-GL` read), responsnya file (blob), bukan JSON:

- `GET /journal/export/xlsx`
- `GET /journal/export/pdf`
- `GET /journal/export/csv`

Query sama dengan `GET /journal` (tanpa `page` / `limit`): `startDate` dan `endDate` **wajib** (`YYYY-MM-DD`, maksimal 1 tahun), `status` (boleh berulang), `transactionType`, `source` (`manual`/`system`), `account` (boleh berulang), `tags` (boleh berulang), `search`, `sortBy` (default `transactionDate:asc`; boleh satu kunci atau beberapa dipisah koma, mis. `transactionDate:desc,transactionNumber:desc`).

Kirim filter yang sedang aktif di halaman daftar jurnal apa adanya supaya isi file sama dengan yang tampil. Nama file ada di header `Content-Disposition` (`journal-YYYYMMDD-YYYYMMDD.<ext>`); header ini diekspos lewat CORS sehingga bisa dibaca dari browser.

Isi: satu baris per baris jurnal (No. Jurnal, Tanggal, Tipe, Status, Sumber, Catatan, No. Akun, Nama Akun, Keterangan, Debit, Kredit) dan satu baris Total per jurnal. Jika jumlah jurnal melebihi 20.000, backend menjawab 400 dengan pesan agar filter dipersempit; tampilkan pesan itu ke pengguna.

Unduh dengan `fetch`/axios `responseType: 'blob'` (token lewat header, jadi bukan tautan `<a href>` biasa).
