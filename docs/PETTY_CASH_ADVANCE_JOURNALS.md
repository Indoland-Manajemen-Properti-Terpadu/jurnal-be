# Jurnal advance kas kecil

## Kontrak perilaku

Route dan permission tetap memakai permission kas kecil yang ada. Semua jurnal, status dokumen,
audit, dan mutasi buku kas ditulis dalam transaksi MongoDB yang sama; pengulangan aksi yang sudah
selesai ditolak oleh status dokumen.

- `POST /v1/petty-cash/advances/:id/disburse`: jurnal Debit Uang Muka Karyawan / Kredit Kas Kecil
  pada tanggal penyerahan. Response advance menyertakan `advanceAccount` dan `disbursementJournal`.
- `POST /v1/petty-cash/advances/:id/custodian-verify`: sisa kembali dijurnal Debit Kas Kecil /
  Kredit Uang Muka; kekurangan dibayar dengan jurnal sebaliknya. `cashSettlementJournals`
  menyimpan jejak jurnal, termasuk bila pertanggungjawaban ditolak dan diajukan ulang.
- `POST /v1/petty-cash/advances/:id/finance-verify`: hanya approval terakhir yang memposting
  Debit Beban/PPN Masukan / Kredit Uang Muka, menggunakan tanggal transaksi pertanggungjawaban.
  `settlementJournal` pada advance dan `expenseJournal` pada voucher menunjuk jurnal yang sama.
  Pertanggungjawaban nihil tidak membuat jurnal beban atau voucher.
- Reimbursement tetap mengganti seluruh nilai voucher. Voucher dengan `expenseJournal` tidak
  memposting beban/PPN lagi; jurnal pengisian dana adalah Debit Kas Kecil / Kredit Bank.
  Preview jurnal mengikuti aturan yang sama, termasuk batch campuran voucher baru dan lama.
- Konversi kasbon baru menjadi piutang mereklasifikasi Uang Muka ke Piutang Karyawan, sekaligus
  menjurnal pengisian dana bank yang memang diwajibkan alur konversi saat ini.

## Account Mapping

Key `petty_cash_advance`, label **Uang Muka Karyawan (Kasbon Kas Kecil)**, group `other`.
Default akun adalah **1-10110 — Piutang Lainnya (Cash Advance)** pada site yang sama, jika akun
tersebut aktif, saldo normal debit, dan bisa diposting. Mapping baru atau mapping uang muka yang
masih kosong diisi default ini; pilihan akun yang sudah diatur admin tetap dipertahankan.
Jika akun default tidak tersedia atau tidak memenuhi syarat, mapping tetap kosong dan penyerahan
ditolak sampai admin memilih akun COA yang sesuai.
Deployment menjalankan `node scripts/default-employee-advance-account.js` (dry-run) lalu `--apply`
agar default juga terisi pada site lama tanpa bergantung pada versi migrasi startup. Skrip hanya
mengisi mapping yang belum ada/kosong; pembaruan bersyarat menjaga pilihan admin bila berubah
bersamaan dengan deployment. Akun yang tidak layak dilewati dan jumlahnya dicatat di log deployment.

Akun disimpan pada advance saat penyerahan sehingga perubahan mapping hanya memengaruhi
penyerahan berikutnya. Kas Kecil memakai akun dana, Beban memakai baris pertanggungjawaban,
dan PPN Masukan memakai akun pembelian pajak, sesuai konfigurasi yang sudah ada.

## Data lama

Tidak ada backfill jurnal otomatis atau perubahan histori saat startup.
Advance yang sudah diserahkan tanpa `disbursementJournal` tetap memakai penyelesaian kas lama;
saat verifikasi Finance berikutnya, biaya langsung dijurnal dengan lawan Kas Kecil (tanpa
mengkredit Uang Muka yang sebelumnya tidak pernah didebit). Voucher lama tanpa `expenseJournal`
tetap diposting sekali pada reimbursement. Voucher lama yang sudah direimburse tidak berubah.

Rekonsiliasi memperhitungkan advance/voucher yang sudah dijurnal dan belum diisi kembali,
serta mutasi kantong yang sudah dijurnal. Saldo GL kas kecil tidak selalu sama dengan pagu.
Kebijakan blokir tutup buku untuk item kas kecil yang masih menggantung tetap berlaku.

## Verifikasi

Jalankan unit test petty cash dan `npm run check:permissions`. Unit test service menggunakan
model yang dimock; tidak menjalankan transaksi terhadap database dev. Periksa penyerahan,
sisa/kekurangan/nihil, approval berjenjang, pengajuan ulang, pajak, perubahan mapping,
kompatibilitas data lama, konversi piutang, rollback, dan reimbursement campuran.

## Penyesuaian frontend (PRO-153)

Ada dua frontend: preview pribadi dan production yang dikelola tim FE. Kontrak backend ini sama
untuk keduanya; integrasi production dikoordinasikan dengan Rizky melalui PRO-153.

- Tampilkan mapping `petty_cash_advance` dari `GET /v1/settings/account-mappings` (group `other`);
  simpan akun lewat endpoint update mapping yang sudah ada. Tidak perlu hardcode ID akun COA.
  Admin memilih akun AR/ALL yang aktif, bukan induk/kontra. Mapping kosong menghasilkan
  `400` dengan `data.errorCode=DEFAULT_ACCOUNT_NOT_CONFIGURED` saat penyerahan.
- Setelah penyerahan, refresh advance, dana/buku kas, dan jurnal. Gunakan `disbursementJournal`
  untuk tautan jurnal. Setelah verifikasi custodian gunakan `cashSettlementJournals` untuk mutasi
  sisa/kekurangan. Akun uang muka dikunci setelah dipakai jurnal sesuai aturan COA yang sudah ada.
- Tetap ikuti `canVerify`, `verifyStage`, dan status approval berjenjang. `settlementJournal`
  baru terisi setelah verifikasi terakhir Finance untuk pertanggungjawaban bernilai positif.
  Jangan menganggap semua respons finance-verify langsung membuat jurnal. Nol pengeluaran
  dengan seluruh uang kembali selesai tanpa voucher biaya.
- Voucher advance dengan `expenseJournal` sudah membebankan biaya, tetapi tetap menunggu
  reimbursement untuk mengisi kas. Tampilkan `datedJournalPreview` dari server, jangan membuat
  estimasi jurnal biaya sendiri. Untuk voucher ini pengisian dana hanya FUNDING (ditambah
  VARIANCE bila perlu); batch campuran tetap dapat memiliki VOUCHER untuk biaya yang belum diposting.
  `expenseBreakdown`/`taxBreakdown` pada preview hanya berisi beban/pajak yang akan diposting.
- Rekonsiliasi memakai `expectedGlBalance` dan `glDifference`; jangan lagi membandingkan GL
  langsung dengan pagu. `postedAdvanceAmount`/`postedVoucherAmount` menjelaskan pengurang pagu,
  dan `precision` mengikuti pengaturan site.
- Tidak ada route atau permission baru. Gunakan permission dan idempotency flow yang sudah ada.

Skenario UAT: belanja sama dengan advance, lebih kecil + sisa kembali, lebih besar + tambahan
dibayar, nihil, penolakan/pengajuan ulang, approval beberapa tingkat, mapping diubah setelah
penyerahan, PPN, reimbursement campuran voucher lama/baru, serta periode terkunci.
