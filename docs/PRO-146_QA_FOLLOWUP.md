# Review ulang PRO-146

Sumber: hasil uji Raga pada komentar Jira 10404 (3 Desember 2026), dibandingkan
dengan implementasi main-backend dan Svelte pada 17 Desember 2026.

1. **Persetujuan pengaju dengan singleUserOverride:** fitur yang sengaja
   melonggarkan pemisahan orang per dana, bukan pemberian role approval baru.
   Penggunaan dicatat sebagai SOD_OVERRIDE. Tanpa override, pelaku yang wajib
   terpisah dan penyetuju tingkat sebelumnya harus mendapat canDecide/canVerify
   false; flag API diperbaiki agar mencerminkan pemeriksaan aksi. FE React perlu
   mengikuti flag dan konfigurasi, tidak memblokir pengaju secara mutlak.
2. **Pilihan pajak hanya data uji:** masalah konfigurasi kode pajak/akun pembelian.
   Lookup memang hanya mengirim pajak yang memiliki purchaseAccount. Tidak
   membuat kode atau tarif pajak otomatis. Svelte memberi petunjuk jika daftar
   pajak pembelian kosong.
3. **Riwayat verifikasi Finance hilang:** bug tampilan. API kini memuat nama
   financeVerifiedBy pada detail voucher; Svelte menampilkan pelaku dan waktunya.
   React perlu memasukkan financeVerifiedAt/financeVerifiedBy ke perjalanan dokumen.
4. **Subtotal termasuk PPN disebut sebelum pajak:** bug tampilan/perhitungan
   preview. Svelte menampilkan DPP/beban + PPN sebelum simpan. Contoh bruto
   111.000 dengan 11% menghasilkan DPP 100.000 + PPN 11.000, total tetap 111.000.
5. **Saldo GL dibandingkan langsung dengan kas:** perbedaan dapat sah, terutama
   untuk transaksi lama yang belum diposting. Hasil rekonsiliasi harus mengikuti
   expectedGlBalance/glDifference dan isBalanced, bukan selisih GL dengan pagu
   atau saldo tunai saja. Rekonsiliasi posted/legacy sudah ada pada implementasi
   terkini dan lolos tes regresi.
6. **Kas tersedia berbeda dari kas di tangan:** reservedAmount mengurangi saldo
   yang boleh dipakai; availableCash = cashBalance - reservedAmount. Rumus valid.
   Svelte sudah menampilkan cadangan; React perlu menjelaskan komponen ini.

Tambahan temuan sesi 16 Desember: pembuatan dana dengan accountId sama dengan
fundingBankAccountId kini ditolak 400 INVALID_BANK_ACCOUNT sebelum penulisan data,
bukan berakhir dengan pesan jurnal kosong.

## Verifikasi

- Unit backend kas kecil: 86 tes lulus, termasuk pemisahan orang, pengecualian
  eksplisit, role tidak sesuai, approval selesai, dan validasi akun sumber sama.
- Pemeriksaan route permission: lulus 500 route (tanpa koneksi database).
- Svelte: 3 tes preview lulus, svelte-check 0 error (60 warning lama), build lulus.
- Lint berkas backend yang diubah: 0 error, 3 warning RegExp yang sudah ada.
- Lint seluruh repo masih gagal pada berkas lain (63 error, 38 warning).
- Collection All Features diperbarui melalui MCP. Salinan request disimpan pada
  postman/pro146-qa-followup.postman_collection.json. Request tidak dijalankan
  terhadap API live dalam perubahan ini; tes lokal tidak membuktikan hasil deploy.

Contoh request dapat dijalankan ulang dengan base_url, token, dan ID fixture di
environment Postman. Untuk GET reimbursement, pettyCashExpectedCanDecide dapat
diisi true/false sesuai aktor, konfigurasi dana, dan tahap yang dipilih.
