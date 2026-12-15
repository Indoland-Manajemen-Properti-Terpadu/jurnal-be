# PRO-158 — Perbaikan review Raga

15 Desember 2026. Sumber: [komentar Raga 10523](https://proapps1.atlassian.net/browse/PRO-158?focusedCommentId=10523) dan balasan Rizky 10526. Angka produksi yang ditulis Raga adalah temuan UAT, bukan angka yang sudah diverifikasi pada perbaikan ini.

## Perbaikan

1. AR overview, pelanggan, daftar faktur, drawer, kartu ringkas penjualan, API umur lama, dan AP hutang per vendor memakai snapshot laporan umur yang sama. Bentuk respons adapter lama dipertahankan. Saldo negatif/overpaid tetap dihitung. Pengecualian spesifikasi dipertahankan: dokumen masa depan tetap masuk total operasional AR hari ini, dengan jumlah/nilai terpisah dan jembatan rekonsiliasi; belum masuk umur laporan. Di luar pengecualian ini, angka pada tanggal yang sama berasal dari snapshot yang sama.
2. Kontrol rekonsiliasi hanya akun daun kategori AR/AP. Referensi mapping/kontak/dokumen yang menunjuk bank, biaya, piutang karyawan, akrual biaya, retensi atau barang diterima belum ditagih dikecualikan. Akun induk memperluas cakupan anak, tidak ikut dijumlahkan sebagai posting. Penolakan akun dan posting kontrol yang hilang diberi peringatan.
3. Retensi mengikuti mapping site `purchase_retention_payable` (seed 2-10151); saldo legacy 2-10160 tetap diperhitungkan terpisah. Barang diterima belum ditagih mengikuti mapping sendiri. Pelepasan retensi tidak menjadi faktur umur hutang.
4. Pembayaran dan retur terhubung memakai mutasi bersih akun kontrol pada tanggal jurnal, satu kali per jurnal. Fallback legacy tanpa posting kontrol diberi peringatan. Pembayaran multi-faktur menggunakan proporsi alokasi tersimpan terhadap total kontrol aktual; ketidaksesuaian dilaporkan. Refund dan transfer kredit retur antar faktur tetap mempertahankan kredit pada sumber. Pada hutang per vendor, kredit retur tidak lagi dikurangkan dua kali melalui `netPayable`; uang muka belum digunakan tetap informasi terpisah.
5. Diagnostik selisih menampilkan tanggal, nomor jurnal, akun/debit/kredit, faktur terkait, dan kontribusi dengan arah saldo faktur minus buku besar. Komponen dokumen tanpa jurnal dan pembulatan ada di `adjustments`. `amount` adalah mutasi, `differenceAmount` adalah kontribusi; keduanya tidak boleh disamakan. Selisih nyata tidak dibuat nol secara paksa.
6. PDF memakai tabel lampiran tunggal dengan header berulang, subtotal inline, dan ringkasan peringatan menurut jenis. Semua faktur tetap diekspor. Persentase berformat Indonesia; presisi uang tetap mengikuti site. PDF AR/AP sintetis 30 faktur kini dua halaman dan telah diperiksa visual.
7. FE pribadi diperbaiki lokal: kartu angka ringkas dengan nilai lengkap pada title/label aksesibilitas, detail akun/debit/kredit/kontribusi selisih, pager 25 baris di dalam kartu, dan informasi faktur masa depan yang menjelaskan pengecualian total operasional AR. Persentase koma, negatif merah, hari lewat jatuh tempo dan tautan kontak berizin sudah tersedia. FE production milik Rizky tetap aplikasi terpisah; perubahan di repo pribadi belum dipush.

## Bukti verifikasi

- 456 tes lulus dalam 49 suite: laporan, storage mock, HTTP/RBAC, adapter meja kerja, penjualan/pembayaran/retur, ringkasan pembelian dan alur pembelian. Tidak ada integration test DB dev.
- `check:permissions`: 500 route lulus, memakai konfigurasi dummy tanpa koneksi DB.
- ESLint seluruh JS perubahan: nol error; satu warning RegExp lama di `sale.service.js`. `git diff --check` lulus.
- FE: build lulus, 12 tes Node lokal lulus, regresi browser dengan 33 request API yang seluruhnya diintersep fixture sintetis; nol page error. Mencakup AR/AP, dialog akun/kontribusi, paging, ekspor/cetak, hak akses dan viewport 390px. Svelte MCP tidak tersedia; compiler/build, ESLint dan browser dipakai untuk verifikasi.
- `svelte-check` penuh masih melaporkan 5 error/78 warning di luar komponen laporan: dua implicit-any SearchableSelect, dua union route Sidebar, satu tipe opsi Chart.js dashboard. Tidak dilakukan perbaikan massal di luar laporan.
- Postman All Features: dua request JSON dan dua contoh sintetis diperbarui melalui MCP; assertion rincian selisih/akun postable ditambahkan, URL/auth tetap, hasil dibaca ulang. Ekspor lain memakai kontrak yang sama. Belum menjalankan request tersebut terhadap deployment produksi.

Benchmark Chromium lokal, data sama sebelum/sesudah: 1.500 faktur, 300 pihak, 1.500 peringatan sejenis, precision 4. Hasil ini benchmark sintetis, bukan klaim ukuran/waktu data Demo Site.

| | Sebelum | Sesudah |
| --- | ---: | ---: |
| Halaman | 201 | 64 |
| Ukuran | 7.496.698 byte | 5.941.403 byte |
| Waktu render | 7.964 ms | 979 ms |

Seluruh 1.500 nomor faktur ditemukan kembali lewat ekstraksi teks PDF; peringatan berulang tercetak satu kali. Render contoh AR/AP diperiksa untuk angka negatif, subtotal, header dan footer.

## Retest pada deployment

- Pada site dan tanggal yang sama, bandingkan komponen umur AR overview, pelanggan, drawer, invoice dan laporan; total kerja AR dikurangi komponen futureInvoices harus sama dengan laporan; fokus AAB2002 / PRO/INV/092026/040352. Seluruh bucket harus bersumber dari baris yang sama.
- AP hutang per vendor dan laporan harus sama total, count dan saldo tiap vendor, termasuk invoice negatif; periksa PT Geruite. Pisahkan uang muka belum terpakai dari saldo umur.
- Rekonsiliasi tidak boleh mencantumkan bank/biaya/akun induk/akrual/retensi sebagai kontrol trade. Pastikan retensi aktual tampil terpisah menurut mapping site.
- Jumlah `differenceAmount` pada jurnal dan adjustments harus sama dengan `difference`; `unexplainedDifference=0`. Gunakan rincian untuk memeriksa selisih nyata, jangan hanya menjumlahkan kolom mutasi.
- Periksa FKT/2026/11/0005 terhadap jurnal faktur, pembayaran, retur, refund dan pemindahan kredit. Regresi sintetis membuktikan rekening bank yang salah masuk cakupan dapat mengurangi nilai faktur secara keliru; belum membuktikan penyebab atau saldo benar faktur produksi tersebut.
- Unduh PDF lengkap dan cek waktu, ukuran, halaman, kelengkapan faktur, serta Excel/CSV setelah deploy.

Audit baca-saja rincian faktur produksi melalui SSH belum dijalankan: review persetujuan otomatis menolak karena payload keuangan produksi akan dibawa ke keluaran lokal tanpa persetujuan khusus. Tidak ada data transaksi yang dimigrasikan/diperbaiki secara langsung. UAT data produksi dan konfirmasi faktur spesifik tetap terbuka.
