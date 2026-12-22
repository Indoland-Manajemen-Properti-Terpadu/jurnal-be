# PRO-181 — ekspor daftar pembelian

Frontend production: Rizky Dwi Santoso, ditag pada [PRO-181](https://proapps1.atlassian.net/browse/PRO-181?focusedCommentId=10607). Acuan: [prototipe](https://jurnalproapps.vercel.app/#pembelian/tab/bills), commit `bd739bad2de9d25a74eef0faf7cab22ecfdf0de7`.

FE pribadi dikerjakan terpisah di [AccountingSandbox](https://github.com/Indoland-Manajemen-Properti-Terpadu/AccountingSandbox).

Ekspor detail FPPBJ, pengadaan, PO/SPK, FPB/BAPP, tagihan, PR, dan PV: [panduan integrasi detail](PRO-181_PURCHASE_DETAIL_EXPORTS.md).

## Endpoint download

| Daftar | Endpoint GET |
| --- | --- |
| Permintaan Pembelian / FPPBJ | `/v1/purchase-requests/export` |
| Pesanan Pembelian / PO-SPK | `/v1/purchase-orders/export` |
| Penerimaan Barang/Jasa | `/v1/goods-receipts/export` |
| Tagihan Vendor | `/v1/purchase-bills/export` |
| Pembayaran Pembelian / PR | `/v1/purchase-payment-requests/export` |

Gunakan query `format=xlsx`, `format=csv`, atau `format=pdf` (default `xlsx`). Teruskan filter, pencarian, dan urutan yang sama dengan GET daftar masing-masing. Filter status, vendor, tanggal, tag, pemilik, dan lainnya mengikuti validasi daftar asal. `page` dan `limit` boleh dikirim tetapi diabaikan: ekspor mengambil seluruh hasil yang cocok, dengan site dan cakupan pemilik yang sama dengan daftar.

Respons sukses berupa file attachment, bukan JSON. Download sebagai blob, gunakan nama file pada `Content-Disposition`. Hasil kosong mendapat HTTP 400 dengan pesan `Tidak ada dokumen sesuai filter untuk diekspor`. Frontend harus menonaktifkan tombol Ekspor bila `totalResults === 0`, bukan berdasarkan isi halaman yang sedang dibuka.

Masing-masing route memakai `auth()` dan permission READ yang sama dengan daftar. Gunakan `$can(menuId, 'r')` sesuai akses daftar yang sudah ada; tidak ada permission baru. Pada PO/SPK, backend menghapus kolom NILAI, HUTANG KE VENDOR, total, dan ringkasan nominal bagi pengguna yang hanya mempunyai hak baca Pembelian/penerimaan. Hak melihat harga berasal dari create/update Pembelian atau read pengadaan/approval harga/pesan ulang/pengajuan pembayaran/pembayaran/laporan hutang. Hak Gudang default tidak memenuhi hak melihat harga ini.

## Isi dan format

Ketiga format dibangun dari model laporan yang sama. Nama perusahaan, alamat, judul daftar, periode dokumen, jumlah dokumen, tanggal ekspor aktual (Asia/Jakarta), kolom, baris dan total konsisten. XLSX mengikuti tata letak file contoh: margin kolom, kop perusahaan, pita metadata, header abu-abu, tanggal dan nominal sebagai sel Excel, serta rincian PV yang dapat membungkus baris. CSV memakai UTF-8 BOM dan melindungi teks dari formula spreadsheet. PDF memakai A4 landscape dengan kop perusahaan dan header tabel berulang, referensi panjang yang dapat membungkus, serta nomor halaman.

Presisi uang memakai `GeneralSetting.decimalPrecision` (0–4, default 2). Total dihitung dari nilai mentah, kemudian dibulatkan saat ditampilkan. Nilai jurnal dan penyimpanan transaksi tidak berubah.

Pada Pembayaran, satu baris mewakili satu PR. Kolom PAYMENT VOUCHER memuat nomor, vendor, status, dan nominal bagian PR pada setiap PV, dipisahkan baris baru. PV yang membayar beberapa PR hanya menyumbang alokasi PR yang bersangkutan. Ringkasan memisahkan total pengajuan, sudah dibayar (PV PAID), belum dibayar, pengajuan ditolak bila ada, dan pengajuan dibatalkan bila ada. Pengajuan ditolak/dibatalkan tidak menambah sisa yang masih harus dibayar. PR lama berstatus PAID tanpa referensi PV tetap didukung.

## Kuantitas penerimaan untuk frontend

GET daftar/detail penerimaan sekarang menyertakan:

```json
{
  "quantitySummary": [
    { "unit": "pcs", "ordered": 102, "received": 100, "rejected": 2 },
    { "unit": "rim", "ordered": 11, "received": 10, "rejected": 1 }
  ],
  "orderedQuantityLabel": "102 pcs / 11 rim",
  "receivedQuantityLabel": "100 pcs / 10 rim",
  "rejectedQuantityLabel": "2 pcs / 1 rim"
}
```

Gunakan label tersebut pada daftar dan ringkasan detail; jangan menjumlahkan satuan berbeda. Kolom JUMLAH DITERIMA pada ekspor daftar mengikuti prototipe dan hanya berisi kuantitas diterima. Detail/cetak FPB menampilkan total dipesan, diterima, dan ditolak per satuan secara terpisah.

## Verifikasi lokal

- Unit test kesamaan isi XLSX/CSV/PDF untuk kelima daftar, presisi 0/3, pembulatan total dari angka mentah, pembatasan harga, PR multi-vendor/PV gabungan, referensi PV lama, hasil kosong, validasi filter/format, dan kuantitas per satuan.
- File ketiga format dibuat dengan data contoh untuk kelima daftar; PDF diperiksa secara visual dan nomor dokumen serta pengulangan header diperiksa pada setiap halaman.
- Tidak menjalankan integration test pada database dev.
