# PRO-186 — impor lima master

Kontrak backend untuk frontend production dan frontend pribadi. Mengikuti prototipe commit `6e03bb9d7c95e8b79b7a41a96c112d4c22a2028a` pada tiket [PRO-186](https://proapps1.atlassian.net/browse/PRO-186).

| Fitur | Resource `/v1/...` | Menu |
| --- | --- | --- |
| Produk & Jasa | `products` | `JP-PRDCT` |
| Kategori Produk | `product-categories` | `JP-PRDCT` |
| Satuan | `units` | `JP-PRDCT` |
| Gudang | `warehouses` | `JP-STOCK` |
| Kontak | `contacts` | `JP-CNTCT` |

Untuk setiap resource:

1. `GET /import/template` — unduh XLSX, hak **read**. Alias Kontak `/template/download` juga menghasilkan template baru.
2. `POST /import` — **pratinjau tanpa write**, hak **create**, multipart field `file`.
3. `POST /commit/import` — simpan seluruh batch, hak **create**, multipart `file` yang sama + `previewToken` hasil pratinjau.

**Perubahan kontrak Kontak:** `POST /v1/contacts/import` sekarang hanya melakukan pratinjau. Frontend harus memanggil commit secara terpisah setelah semua baris valid. Tidak boleh langsung menampilkan sukses tersimpan dari respons pratinjau.

Respons pratinjau di dalam envelope `data`:

```json
{
  "kind": "CONTACT",
  "precision": 3,
  "totalRows": 1,
  "validRows": 1,
  "invalidRows": 0,
  "canImport": true,
  "columns": [{ "key": "displayName", "title": "Nama Tampilan" }],
  "rows": [{ "rowNumber": 6, "values": { "displayName": "CV Contoh" }, "errors": [] }],
  "previewToken": "..."
}
```

`errors` berisi `{field,message}`; terjemahkan `field` memakai `columns.title`. Tampilkan nomor baris sumber. Harga pratinjau mengikuti `precision` site; nilai mentah disimpan tanpa pembulatan. Token berlaku 30 menit, terikat file, site, aktor, dan payload yang sudah diselesaikan referensinya. Perubahan referensi setelah pratinjau memerlukan pratinjau ulang. `canImport=false` selalu tanpa token.

Commit sukses: HTTP 201, `data: {imported, importedLines, failed:0}`. Semua baris divalidasi ulang dan disimpan dalam satu transaksi, termasuk counter nomor kontak dan perubahan gudang utama. Kegagalan baris membatalkan semuanya. File yang sudah berhasil ditolak jika diunggah ulang. Sesudah berhasil, muat ulang daftar dari server.

Format upload `.xlsx` atau CSV UTF-8 (pemisah koma/titik koma), maksimal 5 MB dan 5000 baris. Baris data Excel mulai 6; header baris 5. CSV memakai judul kolom yang sama pada baris pertama. Nilai rumus ditolak. Kode, nomor telepon, NPWP, NIK, rekening, dan kode pos memakai format Teks agar nol di depan tidak hilang.

## Sheet dan field

- Produk: `Template Produk`, `Petunjuk Pengisian`, `Referensi Kategori`, `Referensi Satuan`, `Referensi Pajak`, `Referensi Akun`.
- Kategori: `Template Kategori`, `Petunjuk Pengisian`.
- Satuan: `Template Satuan`, `Petunjuk Pengisian`.
- Gudang: `Template Gudang`, `Petunjuk Pengisian`, `Referensi Pengguna`.
- Kontak: `Template Kontak`, `Petunjuk Pengisian`, `Referensi Tipe`, `Referensi Grup`, `Referensi Wilayah`, `Referensi Bank`, `Referensi Akun`.

Seluruh kolom, kelompok LANGKAH, hint, dan petunjuk dibuat dari definisi bersama `productImport.columns.js` dan `productImport.template.js`. Template kosong, contoh berada pada petunjuk. Daftar pilihan mengikuti site saat unduh dan diperiksa lagi saat pratinjau/commit. Referensi Pengguna memuat label nama · email dan kolom email; kolom Jabatan kosong karena belum tersedia pada model pengguna. Tipe/grup Kontak dapat dipisah koma sehingga sengaja tidak diberi dropdown Excel satu pilihan.

Produk: nama, kategori, jenis wajib. Nama/SKU unik tanpa beda huruf, SKU kosong otomatis. Minimal Dijual/Dibeli Ya. Dijual memerlukan harga >0, satuan jual, akun penjualan dan piutang. Dibeli memerlukan satuan beli dan akun pembelian, harga kosong=0. Blok yang Tidak harus kosong (angka nol diterima). Lacak Stok kosong mengikuti jenis (Barang Ya, Jasa Tidak); Jasa tidak bisa dilacak. Akun persediaan wajib jika dilacak; satuan dasar kosong memakai satuan beli lalu jual. Tidak mengimpor gambar, konversi satuan, atau stok awal. Aturan kategori akun backend yang sudah ada tetap berlaku (bukan semua akun debit/kredit).

Produk menambahkan `description`, `buyingInfo.unit`, `sellingInfo.unit`; `unit` tetap satuan dasar. Edit dari klien lama yang tidak mengirim satuan jual/beli mempertahankan nilai hasil impor; `null` eksplisit menghapusnya.

Kategori/satuan: nama wajib, maksimal 100 dan unik tanpa beda huruf; deskripsi maksimal 255.

Gudang: nama unik wajib, kode unik maksimal 20 huruf/angka/tanda hubung (kosong otomatis GDG-###). Semua kode eksplisit dalam file diperhitungkan sebelum membuat kode otomatis. Maksimal satu Gudang Utama Ya per file, default lama dilepas. Gudang pertama otomatis utama. PIC harus pengguna aktif dari site yang sama. Gudang baru aktif; stok tidak diimpor.

Kontak: nama tampilan + email utama merupakan pasangan unik tanpa beda huruf (dibanding seluruh email kontak tersimpan). Tipe/grup multi dengan koma, maksimal 3 grup. Pemasok / Vendor dipetakan ke Supplier. Kota harus sesuai provinsi, provinsi dapat diturunkan dari kota unik. Seluruh alamat pengiriman kosong menyalin penagihan. Satu rekening per baris: bank, nomor, dan atas nama harus lengkap. KTP tepat 16 digit; telepon maksimal 15, NPWP maksimal 16, kode pos maksimal 5. Termin bulat 0–365, kosong=30. AR/AP opsional mengikuti mapping default site dan tetap harus postable sesuai kategori. Nomor kontak dibuat otomatis.

## Frontend production

Tombol Tambah menjadi dropdown (tambah satu / impor). Gunakan modal bersama untuk kelima fitur: unduh → unggah → pratinjau → simpan. Batasi unduh dengan read dan unggah/simpan dengan create. Tampilkan jumlah valid/bermasalah, filter baris bermasalah dan pagination; simpan hanya saat semua valid. Reset token ketika file berubah dan cegah submit ganda ketika request berjalan. Sesudah commit, segarkan data dan hitungan daftar.

Koleksi Postman **All Features** memuat request template/pratinjau/commit kelima fitur; script pratinjau menyimpan token per resource untuk request commit. Request impor tidak dijalankan terhadap database dev dalam pengujian implementasi ini.

## Staging QA follow-up (Raga, comment 10620)

Harga **teks** dengan pola pemisah ribuan Indonesia seperti `10.000`, `125.500`, dan `1.000.000` ditolak pada harga jual maupun beli. Teks asli tetap ditampilkan di baris bermasalah dan tidak diberi token persetujuan. Tulis `10000` atau `10000.50`; untuk pecahan tiga digit yang menyerupai pemisah ribuan (misalnya `10.125`), gunakan sel angka Excel. Sel Excel numerik dibaca dari nilai aslinya, sehingga angka 10000 dengan format ribuan tetap 10000 dan angka 10.125 dengan format desimal tetap 10.125.

Satuan harga berasal dari `buyingInfo.unit` dan `sellingInfo.unit`, terpisah dari satuan dasar `unit`. Frontend harus mempertahankan pemetaan nama/id tiap satuan dari respons API, memakai satuan dasar hanya untuk data lama yang belum punya satuan transaksi. Jangan membagi atau mengalikan harga untuk memperbaiki label. Sistem ini belum menyimpan faktor konversi box-ke-pcs; perbedaan nama satuan tidak berarti ada konversi jumlah persediaan otomatis.
