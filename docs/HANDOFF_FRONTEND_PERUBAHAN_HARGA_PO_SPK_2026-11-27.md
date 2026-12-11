# Handoff frontend: Perubahan Harga PO/SPK Saat Membuat Faktur

**Untuk:** tim frontend production Accounting

**Tanggal:** 27 November 2026

**Rujukan:** [prototipe Pembelian](https://jurnalproapps.vercel.app/#pembelian), [catatan PM](https://claude.ai/artifact/Muw3prYrQ3jsrQ4WbgQL9W)

Implementasi frontend pada checkout lokal `accounting` hanya dipakai sebagai preview pribadi. Dokumen ini adalah kontrak untuk implementasi production oleh tim frontend.

## Hasil yang diharapkan

Faktur yang berasal dari PO/SPK atau FPB/BAPP menggunakan harga satuan, pajak item, diskon, ongkir, dan termin PO/SPK yang disetujui. Pengguna boleh mengisi **total pada invoice vendor** sebagai pembanding, tetapi angka itu tidak menjadi nominal tagihan. Jika total vendor berbeda dari pratinjau sistem, tampilkan **Ajukan ubah harga PO/SPK**. Pengguna memasukkan harga satuan usulan per item serta alasan. Pengajuan melewati approval Chief Finance lalu Building Manager secara default. Faktur belum bisa disimpan atau diverifikasi selama pengajuan masih menunggu. Setelah approval terakhir, pengguna memuat ulang pratinjau dan baru menyimpan faktur dengan harga PO/SPK terbaru.

Alur ini berlaku untuk faktur dari penerimaan barang (FPB), berita acara pekerjaan jasa (BAPP), dan tagihan langsung dari PO/SPK tanpa penerimaan. Faktur DP yang dibuat langsung dari PO/SPK tetap mengikuti jadwal termin PO/SPK. Satu pengajuan perubahan harga hanya untuk satu PO/SPK.

## Rancangan layar

| Tempat | Perilaku |
| --- | --- |
| Form faktur | Pilih sumber seperti alur yang ada. Tampilkan qty yang masih dapat difaktur. Harga satuan dan pajak item bersifat baca saja; sembunyikan input diskon, ongkir, dan termin pembayaran untuk baris PO. PPh tetap dapat diisi. Faktur manual tetap memakai inputnya saat ini. |
| Total invoice vendor | Input opsional untuk membandingkan dokumen vendor dengan `preview.total`. Beri label yang jelas bahwa ini **bukan nominal tagihan**. Bandingkan pada `preview.precision` (0–4 digit), bukan selalu dua digit. |
| Total berbeda | Tampilkan nilai sistem dan total vendor, lalu tombol **Ajukan ubah harga PO/SPK**. Nonaktifkan simpan. Jika faktur menggabungkan beberapa PO, minta pengguna membuat faktur terpisah per PO untuk pengajuan perubahan harga. |
| Dialog pengajuan | Tampilkan item PO yang masih terbuka, harga lama, input harga satuan baru, dan alasan wajib. Item yang sama dalam beberapa penerimaan cukup muncul sekali. Kirim hanya item yang harganya berubah. Simpan nomor dan total invoice vendor sebagai konteks approval. |
| Menunggu approval | Tampilkan status/tahap approval dan tautan ke detail PO/SPK. Tahan simpan faktur. Sediakan **Perbarui status** yang memanggil preview ulang. Jika ditolak, pengguna dapat mengajukan ulang. Jika disetujui, hitung ulang dan pastikan pembanding cocok sebelum mengaktifkan simpan. |
| Daftar approval | Tampilkan pengajuan yang dapat diputuskan oleh pengguna pada tingkat aktif. Buka detail PO/SPK untuk melihat alasan, nomor/total invoice, item dan harga lama→baru, serta riwayat approval. |

Server menghitung pembagian nilai untuk DP, termin bertahap, termin berkala, retensi, pajak, dan diskon PO/SPK. Frontend mengirim harga satuan usulan dan memakai semua total dari preview server; jangan menghitung jadwal pembayaran sendiri.

## Kontrak API

Semua respons sukses memakai `{ "code": 200, "message": "...", "data": ... }`; create memakai HTTP 201. Semua endpoint memerlukan autentikasi dan site aktif.

| Metode dan path | Hak | Kegunaan |
| --- | --- | --- |
| `GET /v1/purchase-bills/sources?source=RECEIPT` atau `source=ORDER&purchaseOrder=...` | Pembelian read | Dokumen dan item terbuka untuk faktur; pilih ID penerimaan target pada hasil `RECEIPT`. Baris penerimaan memiliki `purchaseOrderItem`, `purchaseOrder` induknya ada pada dokumen. |
| `POST /v1/purchase-bills/preview` | `JP-PURCH.create` | Body sama dengan create. Respons memuat `total`, `finalAmount`, `precision`, `items`, `dueDate`, `priceChangePending`, dan `pendingPriceChange: { id, purchaseOrder } | null`. Tidak menyimpan faktur. |
| `POST /v1/purchase-bills` | `JP-PURCH.create` | Simpan draf; HTTP 409 jika `vendorInvoiceTotal` berbeda dari total PO/SPK atau perubahan harga masih pending. Nilai dan diskon faktur berasal dari PO/SPK. |
| `POST /v1/purchase-orders/:orderId/price-changes` | `JP-PURCH.create` | Ajukan perubahan harga satu PO/SPK; HTTP 201, `data` adalah pengajuan dengan `id`, `status: PENDING_APPROVAL`, `approvalPlan`, `approvalStage`, dan `items`. Faktur **tidak** dibuat otomatis. |
| `GET /v1/purchase-orders/price-changes?status=PENDING_APPROVAL&page=1&limit=100` | Hak read PO atau `JP-PURCH-APR-PRICE.read` | `data.results[]` memuat pengajuan, `purchaseOrderRef`, dan `canDecide` untuk antrian approval. Filter opsional `purchaseOrder`. |
| `GET /v1/purchase-orders/:orderId` | Hak read PO atau `JP-PURCH-APR-PRICE.read` | `data.pendingPriceChange` berisi rincian pengajuan aktif, `items[].description`, harga lama/baru, alasan, `approvalPlan`, `approvalStage`, `pendingApprovers`, `canDecide`; `null` bila tidak ada. |
| `POST /v1/purchase-orders/price-changes/:changeId/approve` | `JP-PURCH-APR-PRICE.update` | Body `{ "approvalStage": 0, "note": "..." }`; sesudah approval terakhir PO/SPK diperbarui. Respons `data` adalah pengajuan; muat ulang detail PO. |
| `POST /v1/purchase-orders/price-changes/:changeId/reject` | `JP-PURCH-APR-PRICE.update` | Body `{ "approvalStage": 0, "reason": "..." }`; penolakan mewajibkan alasan. |

Contoh pratinjau faktur dari penerimaan:

```json
{
  "source": "RECEIPT",
  "transactionDate": "2026-11-27",
  "goodsReceipts": ["671f50a39c12345678900001"],
  "vendorInvoiceNumber": "INV-001",
  "vendorInvoiceTotal": 1100000
}
```

Untuk faktur langsung dari PO/SPK, gunakan `source: "ORDER"` dan `purchaseOrders: ["<orderId>"]`. Untuk qty sebagian, gunakan `items: [{ "goodsReceipt": "<id>", "goodsReceiptItem": "<id>", "quantity": 2 }]` atau referensi `purchaseOrder` + `purchaseOrderItem`. Harga, pajak, diskon, dan ongkir yang dikirim dalam payload faktur PO tidak mengubah nilai yang dihitung server. `vendorInvoiceTotal` pada faktur PO yang tersimpan bernilai `null`; nilai yang diisi saat pengajuan tersimpan pada data pengajuan perubahan harga.

Contoh pengajuan harga:

```json
{
  "items": [
    { "purchaseOrderItem": "671f50a39c12345678900002", "newUnitPrice": 275000 }
  ],
  "reason": "Harga invoice vendor berbeda dari PO",
  "vendorInvoiceNumber": "INV-001",
  "vendorInvoiceTotal": 1100000
}
```

`items` wajib berisi minimal satu item PO yang belum seluruhnya difaktur; `newUnitPrice >= 0`. Item yang sama tidak boleh dikirim dua kali. `reason` wajib dan maksimum 2.000 karakter. `vendorInvoiceNumber` maksimum 100 karakter. Pengajuan yang masih menunggu untuk PO yang sama ditolak 409; draf faktur PO yang sudah tersimpan juga harus diselesaikan atau dibatalkan sebelum pengajuan baru.

## Approval dan akuntansi

### Faktur DP CBD (PO barang, bayar 100% di muka)

Untuk faktur yang hanya berisi baris uang muka, FE membaca `data.advanceOnlyPriceChangeEligible` dari `POST /v1/purchase-bills/preview`. Nilai yang sama tersedia sebagai `data[].advanceOnlyPriceChangeEligible` pada `GET /v1/purchase-bills/sources?source=ORDER&purchaseOrder=<id>` dan `data.advanceOnlyPriceChangeEligible` pada detail PO. `true` hanya untuk PO barang dengan `termSnapshot.advanceType=full`, tagihan sekali, dan baris `ADVANCE` bernilai positif yang belum difaktur. DP sebagian, SPK jasa, dan baris DP yang sudah difaktur bernilai `false`. Tombol pengajuan tetap ditahan bila `priceChangePending=true`, faktur draf PO sudah ada, atau lebih dari satu PO dipilih.

Contoh PO/2026/12/0009 sebelum perubahan: `advanceOnlyPriceChangeEligible: true`, `advanceAmount: 3330000`, `total: 3330000`, baris `ADVANCE` 1 × 3000000 dan baris fisik 50 × 0. Contoh DP 30% + pelunasan: `advanceOnlyPriceChangeEligible: false` meskipun memiliki baris `ADVANCE`.

Untuk perubahan harga CBD dari DPP Rp 3.000.000 menjadi Rp 3.250.000, kirim `POST /v1/purchase-orders/<orderId>/price-changes` dengan `items: [{ purchaseOrderItem: "<id baris ADVANCE>", newUnitPrice: 3250000 }]` dan `reason`. Respons pengajuan berstatus `PENDING_APPROVAL`; belum mengubah PO. Setelah approval terakhir, respons keputusan berstatus `APPROVED`. Muat ulang detail PO: harga baris ADVANCE menjadi Rp 3.250.000, `advanceAmount` dan `total` menjadi Rp 3.607.500 dengan PPN 11%, sedangkan baris fisik tetap 50 × Rp 0. Muat ulang pratinjau faktur DP sebelum menyimpannya.

- Tampilkan tombol keputusan hanya jika `$can(MENU.PURCHASE_APPROVAL_PRICE, 'update') && pendingPriceChange.canDecide`. Kirim `approvalStage` terbaru (berindeks nol). Ambil urutan dan nama approver dari `approvalPlan`, karena admin dapat mengatur alurnya di Pengaturan > Alur Persetujuan.
- Setelah keputusan pertama, status pengajuan tetap `PENDING_APPROVAL`. Setelah keputusan terakhir menjadi `APPROVED`; harga PO/SPK dan baris jadwal yang belum difaktur dihitung ulang. Jika ditolak, PO/SPK tetap pada harga lama.
- Untuk FPB/BAPP yang telah diposting, approval terakhir membuat jurnal penyesuaian pada tanggal approval untuk qty yang telah diterima tetapi belum difaktur. Item persediaan memakai akun penyesuaian persediaan `8-10001`; barang nonstok/jasa memakai akun bebannya, dengan lawan akun Barang Diterima Belum Ditagih. Nilai persediaan stok yang sudah tercatat tidak dinilai ulang.
- Qty yang telah difaktur sebelumnya tidak ikut jurnal penyesuaian harga. Jika faktur lama kemudian di-void, server membuat jurnal penyesuaian pada tanggal void untuk qty yang terbuka kembali berdasarkan harga PO terbaru.
- Lampiran invoice vendor diunggah melalui endpoint lampiran faktur setelah draf berhasil disimpan; pengajuan harga menyimpan nomor dan total invoice sebagai konteks, bukan berkas.

## Penanganan respons dan kriteria penerimaan

- HTTP 409 pada simpan faktur dengan total berbeda: tampilkan langkah ajukan perubahan harga. HTTP 409 pada keputusan: muat ulang detail karena tahap/status berubah. HTTP 400 pada pengajuan: tampilkan pesan validasi item, alasan, atau status PO. Jika periode akuntansi tertutup, approval terakhir dapat ditolak sampai periode dibuka.
- Pratinjau ulang setelah mengubah sumber, qty, tanggal, PPh, atau total pembanding. Abaikan respons lama yang tiba setelah input terbaru. Saat request pending atau pratinjau belum selesai, tombol simpan nonaktif.
- Periksa alur PO tanpa FPB/BAPP, FPB barang, BAPP jasa, DP + pelunasan, termin bertahap, dan termin berkala. Baris yang sudah difaktur tetap pada historinya; baris terbuka mengikuti harga baru. Bandingkan hasil hanya dengan `preview.total` dan `preview.precision`.
- Setelah approved, isi ulang sumber/pratinjau sebelum menyimpan faktur. Jangan mengandalkan harga lama yang masih tersimpan di state form.

## Verifikasi backend saat handoff

`npm run check:permissions` lulus untuk 427 route. ESLint pada file fitur lulus. Tiga tes unit perhitungan akrual setelah perubahan harga lulus. Lint seluruh repo masih melaporkan error lama pada modul di luar fitur ini.
