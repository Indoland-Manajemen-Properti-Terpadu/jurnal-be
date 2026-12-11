# PRO-152 — perlindungan COA

Kontrak yang dituju (auth + permission route tetap berlaku):

- DELETE /v1/accounts menolak 400 secara atomik jika salah satu akun memiliki anak aktif (termasuk relasi headAccount satu arah), terkunci, punya jurnal atau referensi aktif. Tidak ada cascade anak. Akun daun tanpa penggunaan dapat dihapus.
- PATCH /v1/accounts/:id/archive menolak pengarsipan akun terkunci, punya anak aktif, saldo mentah bukan nol, atau referensi aktif. Membuka arsip tetap diizinkan untuk akun yang tidak terkunci.
- Referensi deleted:true diabaikan, kecuali Kontak yang memakai flag deleted sebagai arsip yang dapat dipulihkan. Kontak terarsip tetap dihitung karena dapat dipulihkan. Pesan kesalahan menyebut nama entitas pemakai dan status arsipnya.
- Create/update COA menolak nama kosong setelah trim, nama aktif duplikat pada site yang sama, dan isAllUser:false tanpa user/role setelah digabung dengan nilai tersimpan.
- Create/update metode pembayaran memvalidasi akun milik site, aktif, tidak diarsip dan postable; defaultAccount kategori KB, feeAccount BOP/BLN. Metode bawaan external_id=proapps-deposit memakai KLL (penyelesaian liabilitas deposit pelanggan), sesuai seed Deposit Unit. Null boleh untuk melepas akun; defaultAccount tidak diisi otomatis dengan piutang. adminFee:0 mengosongkan feeAccount; PATCH/PUT tanpa adminFee mempertahankan nilainya.
- Respons daftar/detail COA menambahkan isInUse serta referenceDescription untuk indikator FE; isHead/isPostable tetap tersedia.
- Kategori Produk (sales PDP/PLN, purchase HPP/BOP/BLN, inventory PSD, receivable AR) dan Kontak (AR/AP termasuk import) sudah divalidasi di main-backend. Jangan mengubah data lama secara otomatis.
- Akun beban untuk pajak diperbolehkan untuk PPN tidak dapat dikreditkan; pajak tidak selalu harus akun aset/hutang. Aturan tax.rules.js tetap berlaku.

FE production perlu: checkbox/aksi mengikuti isHead/isLocked/isInUse dan saldo; dropdown aktif/postable serta kategori sesuai; backspace/clear mengirim null; slot mapping opsional clearable; inventory tracking dapat dilepas; pesan sukses Indonesia; validasi akses/nama dan penanganan pesan 400.

Validasi akhir:

- 125 tes terkait lulus (10 suite), termasuk 28 tes regresi baru.
- `npm run check:permissions`: lulus 479 route setelah rebase terhadap update main-backend terbaru (dummy env lokal; tidak terhubung DB).
- ESLint file yang berubah: tidak ada error; satu warning require dinamis yang sudah ada.
- Uji seluruh unit: baseline 17 suite gagal/7 tes gagal; set kegagalan identik pada revisi awal perbaikan. Kegagalan lama meliputi mock mongoose Node 26, dependensi yang belum tersedia, dan fixture test yang hilang. Tidak ada integration test DB dev.
- `npm run lint`: repo belum bersih pada baseline (54 error/38 warning); perbaikan tidak menambah error lint.
- Browser production (Demo Site): checkbox akun induk masih aktif; dropdown metode pembayaran menampilkan 1-10000; mapping tidak memiliki tombol clear. Modal dibatalkan tanpa menyimpan.
- Postman MCP: 11 request didokumentasikan, contoh respons delete diperbarui, 7 request regresi berassertion tersimpan di folder Account / PRO-152. Belum dieksekusi terhadap production; isi fixture QA dahulu. Postman CLI tidak dapat dipakai (`init`: Keychain error), sehingga sinkronisasi dilakukan lewat MCP sesuai permintaan.

Tindak lanjut tim FE production diperlukan; frontend preview lokal tidak diedit. Data uji lama tidak diubah; perlu retest QA setelah deploy backend dan perbaikan FE.

Retest Raga, 10 Desember 2026 (komentar Jira 10505):

- QA mengonfirmasi seluruh 6 bug merah lulus; sisa BE hanya label nomor Voucher Kas Kecil. Tiga catatan lain ditujukan ke FE.
- Agregasi referensi sekarang membawa `voucherNumber`; `referenceDescription` memakainya sebelum fallback ObjectId. Contoh: `Voucher kas kecil: "PCV/2026/12/0012"`. Dokumen lama tanpa nomor tetap memakai ID agar dapat dilacak.
- 17 tes terkait lulus (referensi, proteksi akun, path referensi), termasuk pengujian nomor voucher dan fallback dokumen lama. Permission check lulus 482 route. ESLint kedua file yang berubah tanpa error (satu warning require dinamis yang sudah ada); lint global melaporkan 49 error/38 warning pada bagian lain.
- Dokumentasi request daftar/detail akun diperbarui melalui Postman MCP. Tidak ada perubahan bentuk API, permission, data tersimpan, atau frontend. Pengujian ini menggunakan model mock tanpa koneksi DB dev; hasil production setelah deploy masih perlu dikonfirmasi QA.

Follow-up label dokumen, 10 Desember 2026:

- Melengkapi perbaikan voucher: Tagihan Vendor dan dokumen penjualan/pembelian/biaya memakai `transactionNumber`; Kasbon Kas Kecil memakai `advanceNumber`; Pengisian Kas Kecil memakai `reimbursementNumber`; Berita Acara Aset memakai `number`.
- Nomor tagihan adalah nomor dokumen internal, bukan nomor invoice vendor atau faktur pajak. Nama master tetap dipertahankan. ObjectId hanya cadangan ketika nama/nomor dokumen tidak tersedia.
- 29 tes terkait lulus (3 suite), termasuk 12 kasus tambahan untuk jenis dokumen terkait dan prioritas nomor tagihan. Permission check lulus 482 route; lint file yang berubah tanpa error. Dokumentasi Postman daftar/detail COA disinkronkan lewat MCP. Hasil label production setelah deploy belum diverifikasi.
