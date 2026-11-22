# PRO-116: perubahan API untuk FE (pasangan PRO-111)

Semua endpoint memakai prefix `/v1` dan izin yang sama dengan sebelumnya. Tidak ada perubahan permission. Contoh request ada di Postman `postman/purchase.postman_collection.json` (folder 1 dan folder 5).

## 1. Jenis lampiran tagihan

`POST /purchase-bills/:billId/attachments` (multipart). Field:

| Field | Isi |
| --- | --- |
| `attachments` | berkas (maks 5 berkas, 5MB per berkas) |
| `kind` | `VENDOR_INVOICE` \| `TAX_INVOICE` \| `OTHER` (default `OTHER` bila tidak dikirim) |

Aturan:
- `VENDOR_INVOICE` dan `TAX_INVOICE`: **satu berkas per unggahan dan satu berkas aktif per jenis**. Unggahan baru menggantikan yang lama (berkas lama dilepas dari tagihan). Lebih dari satu berkas dalam satu unggahan ditolak 400.
- `OTHER`: ditambahkan, tidak menggantikan.
- Kirim satu request per kotak unggah (dua kotak unggah berarti dua request).
- Boleh diunggah saat draf maupun sesudah diverifikasi; ditolak hanya untuk tagihan yang dibatalkan.
- **Keduanya opsional**: verifikasi tidak mewajibkan invoice vendor maupun faktur pajak.

Respons detail, list, dan unggah: setiap item `attachments` sekarang punya `kind` dan `kindLabel` ("Invoice vendor", "Faktur pajak", "Lampiran lain"). Lampiran lama tanpa jenis tampil sebagai `OTHER`.

```json
"attachments": [
  { "id": "...", "url": "...", "kind": "VENDOR_INVOICE", "kindLabel": "Invoice vendor" },
  { "id": "...", "url": "...", "kind": "TAX_INVOICE", "kindLabel": "Faktur pajak" }
]
```

## 2. Jatuh tempo dan termin terstruktur di dokumen sumber

`GET /purchase-bills/sources?source=RECEIPT|ORDER&vendor=`: setiap dokumen sumber mendapat dua field baru (`termName` tetap ada untuk kompatibilitas, tetapi sebaiknya tidak dipakai lagi):

```json
"term": {
  "paymentTerm": "id master termin",
  "name": "CAD",
  "description": "keterangan dari master termin",
  "advanceType": "none",
  "billingSplit": "single",
  "hasDueTerm": false,
  "dueDays": 0,
  "dueBasis": "receipt_date",
  "dueBasisLabel": "penerimaan",
  "dueText": "jatuh tempo saat penerimaan"
},
"dueDate": "2026-11-10T00:00:00.000Z"
```

- Tampilkan `term.name` dan `term.dueText` sebagai dua baris. Tidak perlu lagi memecah teks di tanda "·".
- `dueDate` hanya terisi bila termin dihitung dari **tanggal penerimaan** (`dueBasis = receipt_date`) dan sumbernya penerimaan.
- Bila `dueDate` bernilai `null` (termin dihitung dari tanggal faktur vendor, atau sumber PO/SPK tanpa penerimaan), hitung di FE: **tanggal faktur + `term.dueDays`** (`dueDays` sudah 0 bila `hasDueTerm` false).
- Faktur dari beberapa penerimaan memakai tanggal penerimaan **terakhir**.
- `term: null` berarti PO tidak punya termin, sehingga server memakai hari termin vendor. Untuk angka pastinya, pakai `dueDate` dari endpoint pratinjau.

## 3. Pratinjau angka tagihan (baru)

`POST /purchase-bills/preview`: body sama dengan `POST /purchase-bills` (tanpa `post` dan `acknowledgeVariance`). Izinnya sama dengan mencatat faktur (menu Pembelian, create). **Tidak ada data yang disimpan.** Perhitungannya memakai kode yang sama dengan saat faktur disimpan, termasuk pembulatan dan presisi desimal, sehingga angka pratinjau sama dengan angka faktur yang tersimpan.

Respons (`data`):

| Field | Arti |
| --- | --- |
| `items` | baris faktur dengan `amount`, `discountAmount`, `taxAmount` per baris |
| `subtotal`, `discountAmount` | jumlah baris dan diskon |
| `taxBase` | DPP (total sebelum PPN) |
| `taxAmount` | PPN |
| `total` | DPP + PPN (angka yang dicocokkan dengan total faktur vendor) |
| `withholdingAmount` | PPh dipotong |
| `finalAmount` | hutang usaha faktur |
| `dueDate`, `paymentTerm`, `termSnapshot` | jatuh tempo dan termin yang akan dipakai |
| `variances` | selisih harga atau total yang nanti wajib dikonfirmasi (`acknowledgeVariance`) saat verifikasi |
| `precision` | jumlah digit desimal untuk tampilan |
| `vendor` | `{ id, displayName }` |

Catatan:
- Uang muka (DP) yang sudah dibayar dipotong saat verifikasi dan **tidak** termasuk di pratinjau.
- Error validasi sama dengan create (400 dengan pesan per baris), sehingga pratinjau juga bisa dipakai untuk validasi sebelum menyimpan.
- Panggil ulang saat qty, harga, pajak, diskon, PPh, atau tanggal berubah (sebaiknya dengan debounce).

## 4. Qty faktur sebagian (sudah didukung)

Daripada mengirim `goodsReceipts: [id]`, kirim baris per baris:

```json
{
  "source": "RECEIPT",
  "transactionDate": "2026-11-22",
  "items": [
    { "goodsReceipt": "<id FPB>", "goodsReceiptItem": "<id baris FPB>", "quantity": 4 }
  ]
}
```

- Untuk sumber PO/SPK: `{ "purchaseOrder", "purchaseOrderItem", "quantity" }`.
- Id baris ada di `lines[]` pada `/sources` (`id` atau `_id`; untuk baris PO juga `purchaseOrderItem`). Batas atas qty adalah `lines[].open` (qty diterima dikurangi qty yang sudah difakturkan); kelebihan ditolak 400.
- `quantity` yang tidak dikirim berarti seluruh sisa. Field `unitPrice` dan `tax` per baris juga bisa dikirim (selisih harga menjadi variance).
- Format body ini sama untuk `/preview`.

## 5. Pengadaan: pemenang saat jalur diganti

`PUT /purchase-requests/:id/procurement`: bila `route` berubah dan `winner` tidak dikirim, server sekarang **mengosongkan pemenang**. Mengirim `winner` tetap dihormati (`null` mengosongkan). Jalur vendor tunggal dengan satu penawaran tetap otomatis menetapkan pemenang.

Minimum penawaran bidding tidak ditolak saat pemenang disimpan, tetapi **ditolak saat pengadaan diajukan** (`POST /:id/procurement/submit`) bila penawaran lengkap kurang dari minimum (2, atau 3 bila nilai di atas Rp10 juta), kecuali `belowMinQuotesReason` diisi. `procurementView.submitErrors` di detail FPPBJ menampilkan alasan yang sama.

## 6. Jawaban poin lain

- **Total faktur vendor** (`vendorInvoiceTotal`) tetap opsional. Selisih lebih dari Rp1 terhadap `total` menjadi variance `TOTAL`, dan verifikasi ditolak kecuali dikirim `acknowledgeVariance: true`.
- **Barang atau jasa**: item FPPBJ punya field `kind` (`GOODS`/`SERVICE`) yang dikirim FE dan menentukan PO atau SPK. `product.inventoryInfo.isTracked` boleh dipakai sebagai nilai awal, tetapi user harus tetap bisa menggantinya (contoh: barang habis pakai yang tidak dilacak stoknya). Field jenis pada master produk belum ada.
- **Lokasi kirim pada FPPBJ**: belum ada. Gudang tujuan diisi di PO (`warehouse`) dan di penerimaan. Masih menunggu keputusan bisnis.
