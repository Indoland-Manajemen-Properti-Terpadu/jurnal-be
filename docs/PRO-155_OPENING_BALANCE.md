# PRO-155 — revisi dan reset saldo awal

Bug dikonfirmasi pada kode backend: semua detail jurnal saldo awal lama dan pembaliknya dijumlahkan sebagai mutasi; publikasi seluruh nilai nol juga ditolak. Riwayat saldo awal yang sudah diganti membuat akun tetap terkunci.

## Kontrak backend

- `POST /v1/accounts/set/save-start-amount` tetap memakai auth, site, dan permission yang sama.
- Publikasi pertama wajib mengandung nilai nonnol. Setelah pernah publikasi, `balances: []` atau semua baris nol boleh mereset saldo awal. `period` tetap wajib dan tunduk pada batas tanggal, tutup buku, serta rekonsiliasi.
- Reset membalik jurnal aktif, mengosongkan snapshot, dan menyimpan audit `UPDATE` dalam transaksi yang sama. Tidak dibuat jurnal pengganti kosong. Response reset: `200`, pesan `Opening balance published successfully`, `data: []`.
- Get Draft setelah reset tetap `isPublished: true`, dengan debit/kredit nol. Simpan Draf setelah publikasi tetap ditolak sesuai kontrak lama.
- Jurnal `OPENING_BALANCE` dengan status `VOID`/`REVERSAL` dikecualikan dari laporan Neraca Saldo, Buku Besar, Laba Rugi, dan Neraca, termasuk saldo sebelum periode, perbandingan, jumlah jurnal dan export yang memakai builder yang sama. Audit jurnal tetap tersedia. Pasangan void/pembalik operasional biasa tidak diubah.
- Akun yang hanya memiliki riwayat saldo awal yang sudah diganti/reset akan dibuka kuncinya saat publish ulang/reset, jika snapshot dan saldo mentah nol. Riwayat operasional tetap melindungi akun. Penghapusan tetap memeriksa hierarki dan referensi aktif; aturan akun induk tidak dilonggarkan.
- Filter laporan juga menangani jurnal revisi yang sudah ada tanpa migrasi data. Untuk memperbarui kunci akun lama, lakukan publish ulang saldo awal yang benar atau reset sesuai kebutuhan.

## Handoff frontend production — Rizky Dwi Santoso

Frontend pribadi berada di `/Users/user/Projects/Indoland/accounting`, dengan editor `src/routes/(app)/settings/initial-balance/+page.svelte`. Ini berbeda dari route production `/general-journal/beginning-balance`. Frontend pribadi juga menolak semua nilai nol di `validate()`; perubahan frontend pribadi tidak membuktikan frontend production sudah diperbaiki. Pekerjaan ini memperbaiki backend dan mengirim handoff tim FE lewat komentar Jira; tidak mengubah kedua frontend.

1. Pada saldo awal terpublikasi, tombol **Perbarui & Publikasikan** tetap tampil/aktif setelah **Kosongkan Semua**. Izinkan submit `balances: []`; publikasi pertama kosong tetap ditolak.
2. Saat **Hanya yang terisi** aktif, pertahankan baris yang sedang diedit/fokus ketika input sementara kosong. Evaluasi ulang filter setelah edit selesai.
3. Tambahkan **Batal Perubahan** untuk memulihkan angka dan tanggal dari snapshot Get Draft terakhir. **Simpan Draf** hanya untuk sebelum publikasi; jangan mengaktifkannya kembali pada status terpublikasi.
4. Perbaiki overflow nominal kartu Buku Besar dan ukuran tombol **Kosongkan Semua** agar angka/label lengkap terbaca.
5. Samakan tampilan tanggal ke `DD/MM/YYYY`; payload API tetap ISO `YYYY-MM-DD`.

## Bukti validasi

- Regresi service dengan model DB tiruan: rangkaian 10 → 85 → 75 → 75 menghasilkan mutasi 75, bukan 415; hanya satu jurnal aktif dihitung; tanggal sebelum konversi baru bersih; reset nol; akun yang sudah dikosongkan hilang dari aktivitas laporan; pembalik operasional tetap dihitung; presisi 3.
- Regresi publikasi: kosong pertama ditolak, reset kosong diizinkan, jurnal pengganti tidak dibuat, akun operasional tetap terkunci, audit tetap disimpan, kegagalan pembalik membatalkan transaksi, periode terkunci tetap ditolak, dan validasi HTTP menerima array reset kosong.
- `npm run check:permissions`: lulus, 487 route setelah rebase pada perubahan terbaru branch utama. Menggunakan konfigurasi tes dummy tanpa koneksi DB dan dependensi tambahan di direktori sementara.
- Unit test penuh: 196 suite lulus / 7 gagal; 1.793 tes lulus / 8 gagal. Tujuh suite gagal direproduksi pada baseline `768a857` tanpa perbaikan ini (ekspektasi export lama, plugin toJSON, PDF stock opname, dan fixture `setupTestDB` yang hilang).
- ESLint seluruh file yang diubah lulus. Lint seluruh repository memiliki masalah baseline yang terpisah dari perbaikan ini.
- Tidak menjalankan integration test pada DB dev dan tidak mengubah data QA/production. Perlu QA ulang production sesudah deployment dan perubahan FE.

Payload sinkronisasi Postman MCP tersimpan di `postman/pro155-mcp-sync.json`. Contoh reset di Postman merupakan contoh kontrak, bukan rekaman transaksi production.
