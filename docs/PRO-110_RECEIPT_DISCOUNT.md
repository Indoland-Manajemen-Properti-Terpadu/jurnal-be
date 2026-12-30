# PRO-110 — diskon biaya penerimaan persediaan

Komentar Raga 10667 (28 Desember 2026) diperiksa terhadap kode `origin/dev`.
Penerimaan sebelumnya mengakrualkan harga sebelum diskon, sedangkan faktur mengurangi
diskon persediaan. Selisih diskon PO akhirnya dianggap selisih harga vendor dan masuk
akun penyesuaian persediaan.

## Perilaku setelah perbaikan

- FPB baru untuk produk persediaan mencatat nilai sebelum pajak dikurangi diskon PO,
  ditambah bagian ongkir. Jurnal persediaan dan kartu stok memakai nilai yang sama.
- Kebijakan ongkir `expense` tetap membebankan ongkir secara terpisah.
- Bagian penerimaan dan clearing faktur parsial memakai alokasi kumulatif; sisa
  pembulatan diambil oleh bagian terakhir. Perubahan harga yang disetujui dan void
  faktur mempertahankan basis diskon ini.
- Snapshot `items.capitalizeDiscount` membedakan penerimaan baru dari penerimaan
  legacy. Penerimaan berikutnya tidak mengambil ulang diskon penerimaan legacy.
- Contoh regresi setara total laporan Raga: Rp1.226.000 sebelum pengurangan diskon
  Rp96.000 menjadi Rp1.130.000. Faktur dengan harga sama hanya membersihkan hutang
  belum ditagih; diskon tersebut tidak muncul sebagai laba penyesuaian.
- Total aktual vendor (`vendorInvoiceTotal`) wajib sebelum verifikasi, termasuk
  jalur simpan sekaligus verifikasi. Pada baseline terbaru, kewajiban ini ternyata
  sudah dihapus; perbaikan ini mengembalikannya. Angka nol tetap valid.

Tidak ada jurnal, stok, atau dokumen historis yang diubah oleh perubahan kode ini.
PO/2026/12/0024, FPB/2026/12/0023, dan FKT/2026/12/0049 belum diaudit langsung ke
database. Koreksi saldo historis memerlukan audit serta skrip dry-run/apply tersendiri
yang ditinjau sebelum dijalankan. Tidak ada integrasi atau mutasi DB dev/staging
dalam validasi ini.

## Tindak lanjut frontend

- PO campuran: tentukan form dari `items.kind`, bukan hanya `isService` header.
  Kirim barang dan jasa melalui request terpisah ke `POST /v1/goods-receipts`.
  Jangan sertakan baris jenis lain meskipun qty nol. BAPP memakai multipart
  `attachments` dan `items` sebagai JSON string; backend menentukan jenis dari baris.
- Tampilkan kolom total faktur vendor pada buat/ubah. Simpan nilai aktual ke
  `vendorInvoiceTotal` melalui POST/PUT `/v1/purchase-bills[/<id>]`, kemudian
  `POST /v1/purchase-bills/<id>/verify`. Endpoint verify sendiri hanya menerima
  `acknowledgeVariance`. Jangan mengisi otomatis dari total sistem sebagai pengganti
  nilai invoice vendor.
- Saat request gagal, tutup dialog konfirmasi, pertahankan input, tampilkan
  `response.message` dan petakan `response.data[].field/message` ke isian form.
- Opsi `/v1/warehouses/options` hanya memuat gudang aktif, belum status opname.
  Jika hak baca gudang tersedia, gunakan `runningOpname` dari daftar/detail gudang
  untuk menonaktifkan gudang yang sedang dihitung. Tanpa hak tersebut jangan memilih
  default secara diam-diam; tetap tampilkan error backend dan izinkan memilih ulang.
  Jangan meminta perluasan RBAC untuk menutupi ketidaksesuaian form.
- BAPP `REJECTED`: buka form edit dan konfirmasi sebelum
  `POST /v1/goods-receipts/<id>/resubmit` dengan `items`, `transactionDate`,
  `deliveryNote`, `warehouse`, `memo` yang diperbaiki. Tambahan lampiran melalui
  `POST /v1/goods-receipts/<id>/attachments` sebelum resubmit.
- Alasan barang ditolak: API saat ini menerima `rejectedQty` per baris dan `memo`
  dokumen, belum alasan per baris. Tampilkan alasan dan simpan ke memo dengan nama
  barang/qty yang jelas; field alasan terstruktur perlu kontrak BE lanjutan.
- Label log ambil dari `documentLabel`/`kind` dan `activity.actionLabel`/`text`;
  jangan menulis BAPP untuk semua FPB.
- Sisa belum diterima dihitung per baris (`quantity - receivedQty - pendingQty`)
  dan dikelompokkan per satuan. Untuk penerimaan tersedia `quantitySummary` serta
  `orderedQuantityLabel`, `receivedQuantityLabel`, `rejectedQuantityLabel`.
- Pisahkan label nilai bruto, diskon, nilai bersih, dan ongkir. Nilai tercatat
  penerimaan adalah `items.accrualAmount + items.advanceAmount`; bagiannya yang
  berupa ongkir ada pada `items.freightAmount`. Jangan membandingkan `amount`
  bruto untuk persetujuan dengan total bersih seolah keduanya basis yang sama.

## Validasi

Regresi terarah mencakup jurnal/stock posting aktual dengan dependency DB dimock,
alokasi parsial, residual pembulatan, legacy, revisi harga, ongkir, CBD, dan total
vendor wajib. Pemeriksaan permission memuat aplikasi tanpa koneksi DB, memakai URL
lokal dummy. Full unit test dan lint repository memiliki kegagalan di luar scope;
hasil lengkap dicatat pada komentar Jira.
