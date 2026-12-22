# PRO-181 — ekspor detail dokumen pembelian

Acuan: [prototipe](https://jurnalproapps.vercel.app/#pembelian/tab/bills), sumber `purchaseDocs.js` pada commit `bd739bad2de9d25a74eef0faf7cab22ecfdf0de7`. Daftar tetap memakai [panduan ekspor daftar](PRO-181_PURCHASE_LIST_EXPORTS.md).

FE production ditangani Rizky Dwi Santoso melalui [PRO-181](https://proapps1.atlassian.net/browse/PRO-181?focusedCommentId=10607). FE pribadi sudah diimplementasikan terpisah di [AccountingSandbox/main](https://github.com/Indoland-Manajemen-Properti-Terpadu/AccountingSandbox/commit/c6f5eb17d576d11878449c751058f457c0a527d4).

## Kontrak download

Semua endpoint adalah **GET**, memakai autentikasi dan site aktif yang sama dengan detail. Query hanya `format=xlsx|csv|pdf`, default `xlsx`.

| Detail | Endpoint | Variabel Postman |
| --- | --- | --- |
| FPPBJ | `/v1/purchase-requests/:requestId/export` | `prId` |
| Pengadaan / bidding / vendor tunggal | `/v1/purchase-requests/:requestId/procurement/export` | `prId` |
| PO / SPK | `/v1/purchase-orders/:orderId/export` | `poId` |
| FPB / BAPP | `/v1/goods-receipts/:receiptId/export` | `grId` |
| Tagihan vendor | `/v1/purchase-bills/:billId/export` | `billId` |
| Payment Request | `/v1/purchase-payment-requests/:requestId/export` | `payRequestId` |
| Payment Voucher | `/v1/purchase-payments/:paymentId/export` | `paymentId` |

Respons 200 berupa **file attachment**, bukan envelope JSON. Gunakan authenticated blob request dan nama file dari `Content-Disposition`. MIME: XLSX `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, CSV `text/csv; charset=utf-8`, PDF `application/pdf`. Filter dan paginasi daftar tidak dipakai pada detail. ID/format tidak valid mendapat 400; hak ditolak 403; dokumen tidak ditemukan pada site aktif 404. PO/SPK pesan ulang yang belum berlaku ditolak 400, sama dengan cetak lama.

Gunakan ID dokumen yang sedang dibuka dan `encodeURIComponent(id)`. Tombol Ekspor menampilkan XLSX, CSV, PDF; disable selama data detail/export dimuat, tampilkan error dan kesempatan mencoba lagi. Aksi **Pratinjau cetak** tetap memakai endpoint `/print` lama dan dibuka terpisah. Ekspor harus tetap memanggil server; jangan membangun file dari ringkasan detail di browser.

## Permission

Setiap endpoint memakai `auth()` + permission READ yang sama dengan detail/cetak, beserta pembatasan site dan pemilik yang sudah ada. Tidak ada menu baru. Batasi tombol FE dengan `$can(menuId, 'r')` pada salah satu menu yang diizinkan:

- FPPBJ: `PURCHASE_FPPBJ`, `PURCHASE_FPPBJ_VERIFY`, `PURCHASE`, atau `PURCHASE_APPROVAL_PROC`. Pemohon dengan hak FPPBJ saja hanya dapat mengunduh miliknya sendiri (`isOwner`).
- Pengadaan: `PURCHASE`, `PURCHASE_APPROVAL_PROC`, atau `PURCHASE_FPPBJ_VERIFY`.
- PO/SPK: `PURCHASE`, `PURCHASE_APPROVAL_REORDER`, `PURCHASE_APPROVAL_PRICE`, `PURCHASE_RECEIPT`, `PURCHASE_PAYMENT_REQUEST`, atau `PURCHASE_PAYMENT`.
- FPB/BAPP: `PURCHASE_RECEIPT`, `PURCHASE_APPROVAL_BAPP`, atau `PURCHASE`.
- Tagihan: `PURCHASE`, `PURCHASE_PAYMENT_REQUEST`, `PURCHASE_PAYMENT`, `PURCHASE_RETURN`, atau `PURCHASE_APPROVAL_PAY`.
- PR: `PURCHASE_PAYMENT_REQUEST`, `PURCHASE_APPROVAL_PAY`, atau `PURCHASE_PAYMENT`.
- PV: `PURCHASE_PAYMENT` atau `PURCHASE_PAYMENT_REQUEST`.

Konstanta di atas merujuk ke `src/constant/roles.js`; gunakan menuId aktual dari konstanta FE yang sudah ada. Backend tetap menjadi penentu akses. Pada ekspor detail PO/SPK, akses Gudang saja menghapus harga satuan, jumlah uang, total, DP/retensi, dan terbilang. Hak harga mengikuti ekspor daftar: create/update Pembelian, atau read approval pengadaan/pesan ulang/harga, PR, PV, atau laporan hutang.

## Isi file

Ketiga format dibuat dari **model dokumen yang sama**, dengan data yang disiapkan melalui pemuat cetak existing. Urutan kop, metadata, panel, item, total, catatan/lampiran dan tanda tangan dipertahankan. CSV menyusun blok yang sama menjadi baris, UTF-8 BOM dan CRLF, dengan perlindungan formula pada teks. XLSX memakai grid 24 kolom dengan sel gabung, Calibri, header abu-abu, nominal dan tanggal sebagai sel bertipe, teks rekening dengan nol di depan, tautan/QR verifikasi bila tersedia. PDF memakai A4, kop perusahaan, header tabel berulang dan nomor halaman; PR/PV landscape dengan bagian ringkasan pada halaman berikutnya. Dokumen panjang dapat bertambah halaman.

- FPPBJ: pemohon, gudang tujuan, IOM, keperluan, barang/jasa, kuantitas/satuan dan verifikasi/persetujuan; tanpa harga.
- Pengadaan: jalur, alasan pemilihan/negosiasi, vendor terpilih, penawaran tiap vendor, rincian harga/pajak, termin, skor dan lampiran.
- PO/SPK: vendor, tujuan/lingkup pekerjaan, termin, rincian komersial (termasuk penggabungan CBD), diskon/pajak/ongkir/DP/retensi, ketentuan dan tanda tangan.
- FPB: kuantitas dipesan/diterima/ditolak dan total **per satuan**, tanpa menjumlahkan pcs dengan rim. BAPP: lingkup, nilai pekerjaan dan persetujuan.
- Tagihan: invoice vendor/pajak, sumber PO/FPB tiap baris, pajak, retur/kredit/DP, PR terkait, nilai tagihan, terbayar dan sisa hutang.
- PR: DP/pelunasan/refund, penerima dan rekening per vendor, faktur/pesanan, transfer masuk terkait, saldo saat pengajuan (fallback saldo saat dicetak untuk dokumen lama), proyeksi saldo, lampiran dan persetujuan.
- PV: alokasi faktur/DP/refund, PR terkait, rekening sumber/tujuan, bukti transfer, biaya admin bank, total keluar rekening, jurnal dan persetujuan.

Nama dan tanggal tanda tangan bersumber dari dokumen. QR/tautan hanya tersedia pada slot yang sudah ditandatangani dan memiliki bukti verifikasi existing. Lampiran dicantumkan sebagai nama berkas, bukan isi file biner yang disisipkan.

Presisi nominal mengikuti `GeneralSetting.decimalPrecision` (0–4, default 2), dibaca sekali per request dan diteruskan ke pemuat/model/renderer. Total dihitung dari nilai mentah sebelum pembulatan tampilan; nilai jurnal tersimpan tidak berubah. Tanggal menggunakan Asia/Jakarta. Tanggal footer adalah waktu ekspor aktual.

## Postman dan validasi

[Accounting / All Features](https://go.postman.co/collection/30956136-e8bf2dec-4d61-4eaf-9669-100bd9b51f7c), folder **10. PRO-181 · Ekspor detail dokumen (XLSX, CSV, PDF)** berisi 21 GET beserta assertion status, MIME, attachment, isi dan signature berkas. Isi `base_url`, `accessToken`, dan ID yang sesuai; `base_url` adalah origin tanpa `/v1`. Gunakan **Send and Download**. Request yang tersimpan belum dijalankan terhadap production.

Verifikasi lokal menggunakan unit test dan data sintetis: tujuh jenis dokumen, tiga format, presisi 0/3/4, penerima multi-vendor, DP/refund, rekening dengan nol di depan, pembatasan harga, kuantitas per satuan, karakter/formula berbahaya, serta kesesuaian scope pemuat data. PDF dirender dengan Chromium dan diperiksa tata letaknya. FE diverifikasi dengan API mock; integration test pada database dev tidak dijalankan.
