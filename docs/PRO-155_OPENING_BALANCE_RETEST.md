# PRO-155 — retest Raga 14 Desember 2026

Menindaklanjuti [komentar 10532](https://proapps1.atlassian.net/browse/PRO-155?focusedCommentId=10532). Perbaikan laporan/reset dari commit 70f1835 telah dinyatakan PASS oleh QA. Pekerjaan ini menangani pembatalan langsung dan klasifikasi pembalik, serta frontend pribadi pada repository AccountingSandbox.

## Kontrak backend

- Jurnal dengan transactionType atau sourceType OPENING_BALANCE tidak boleh dibatalkan langsung lewat POST /v1/journal/:journalId/void. HTTP 400 menjelaskan: "Jurnal saldo awal tidak dapat dibatalkan dari Jurnal Umum. Kosongkan nilai lalu publikasikan ulang melalui halaman Saldo Awal."
- Route memakai HTTP POST dengan hak RBAC delete; properti middleware .delete adalah hak, bukan metode HTTP. Entri Void Journal Transaction lama di Postman yang memakai DELETE diselaraskan ke POST.
- Daftar/detail mengembalikan canVoid=false dan voidBlockedReason. Pengamanan service berlaku pula pada pembalik historis tanpa sourceType dan tidak dapat dilewati opsi bypassSourceBlock generik.
- Publish ulang/reset resmi tetap membalik jurnal dalam transaksi pemilik snapshot. Opsi service allowOpeningBalanceReset membutuhkan session dan tidak diekspos pada request API.
- Pembalik saldo awal baru menyimpan sourceType=OPENING_BALANCE. Daftar, detail dan Jurnal Umum menormalisasi sumber pembalik lama dari transactionType; labelnya Saldo Awal, modul opening_balance. Filter manual/system/opening_balance dan hitungan modul mengikuti klasifikasi ini. Tidak mengubah status maupun audit tersimpan.
- Tidak ada endpoint atau permission baru.

## Pemulihan snapshot lama

Jika jurnal sudah terlanjur dibatalkan sebelum perbaikan dan snapshot masih berisi nilai, lakukan reset eksplisit lewat POST /v1/accounts/set/save-start-amount dengan period yang sesuai dan balances:[]. Alur resmi membersihkan snapshot tanpa membalik ulang jurnal VOID atau membuat jurnal kosong, lalu membuka kunci akun yang bersaldo nol dan tidak memiliki riwayat operasional. Periode terkunci, rekonsiliasi, tanggal dan permission tetap diperiksa. GET tidak mengubah data; tidak ada migrasi massal otomatis. Data QA/production tidak diubah selama pekerjaan ini.

## Handoff frontend production

Frontend pribadi berada di AccountingSandbox (/settings/initial-balance); production amnvn.proapps.id dikelola tim FE. Tim FE perlu mengikuti canVoid/voidBlockedReason, menampilkan Saldo Awal untuk sumber pembalik, dan tetap mengizinkan reset balances:[] setelah publikasi. Pertahankan baris selama fokus ketika filter terisi aktif dan sediakan Batal Perubahan.

Perbaikan pribadi juga mencakup header tabel opaque/sticky, penolakan nominal di atas 15 digit sebelum Number(), pesan mapping ekuitas yang belum tersedia, dan badge saldo normal kontra memakai normalBalance API tanpa dibalik dua kali. Production perlu menerapkan perilaku yang sama dan melakukan QA setelah deployment.

## Verifikasi

- 329 tes unit account/journal pada 30 suite lulus; dummy URI MongoDB port 1, tanpa integration test DB dev. Jest memakai --forceExit karena handle lama pada suite voidability.
- npm run check:permissions lulus untuk 500 route.
- ESLint file backend yang berubah lulus (satu warning lama); lint seluruh repo masih 48 error/38 warning lama.
- Frontend: 6 tes unit PRO-155 dan 15 tes browser lulus, termasuk fixture 198 akun; check 0 error/60 warning lama, build lulus, Svelte autofixer bersih.
- Lint seluruh FE masih gagal pada script/formatting lama. accounts.ts memiliki 10 error any lama (baseline 11); file baru/editor/tes yang berubah lulus lint.
- Postman All Features: patch deskripsi lima request dan contoh HTTP 400 sintetis disiapkan di postman/pro155-retest-mcp-sync.json; contoh bukan hasil eksekusi production.

Perubahan dibuat pada worktree terpisah agar perubahan lokal checkout asli tidak ikut tersentuh. Push branch utama tidak membuktikan deployment production sudah berlangsung.
