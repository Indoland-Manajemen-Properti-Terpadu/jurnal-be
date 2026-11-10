# Petty Cash: Approval Fleksibel (Handoff Frontend)

Repo FE: `~/Projects/Indoland/accounting`. Dikerjakan di sesi terpisah dari backend.

Konteks: approval petty cash (Count, Reimbursement, Voucher, Advance) tidak lagi hardcode BM/CF/Finance. Level dan role approver diatur admin di **Settings > Alur Persetujuan** (`/approval-rules`), sama seperti pembelian. Setting `isPropertyManagement` dihapus.

Menu persetujuan baru (sudah diimplementasikan di BE): `JP-PC-APR-CNT` (opname), `JP-PC-APR-RMB` (reimbursement), `JP-PC-APR-VCH` (voucher), `JP-PC-APR-ADV` (kasbon), `JP-PC-APR-AVF` (verifikasi pertanggungjawaban kasbon). Menu lama `JP-PC-APR`, `JP-PC-APR-BM`, `JP-PC-APR-CF` kini berlabel "(lama)" dan tidak dipakai route lagi.

Tambahan di response: `canDecide` (semua dokumen), `canVerify` dan `pendingVerifiers` + `verifyPlan/verifyStage/verifications` (kasbon, tahap verifikasi Finance), `pendingApprovers` bentuk engine (sama dengan modul pembelian: `[{level, name, mode, roles[{id, name, approved}]}]`, kosong bila tidak ada yang ditunggu). Semua response dokumen (detail, daftar, hasil approve/reject) memuat `pendingApprovers`. Pada kasbon berstatus `CUSTODIAN_VERIFIED`, `pendingApprovers` berisi tahap verifikasi Finance (sama dengan `pendingVerifiers`), jadi FE cukup membaca satu field untuk label "Menunggu ...".

## A. Settings umum
File: `src/routes/(app)/settings/general/+page.svelte`
- Hapus toggle `isPropertyManagement` dan field-nya dari payload `PUT` setting. BE menghapus field ini, jangan dikirim lagi.

## B. Settings > Alur Persetujuan (`/approval-rules`)
- Halaman sudah generik. Pastikan fitur `PETTY_CASH` (`?feature=PETTY_CASH`) tampil dengan 5 langkah: `PETTY_CASH_COUNT`, `PETTY_CASH_REIMBURSEMENT`, `PETTY_CASH_VOUCHER`, `PETTY_CASH_ADVANCE`, `PETTY_CASH_ADVANCE_VERIFY` (label dari API).
- Input `minAmount` per level hanya muncul bila `supportsAmount` (Voucher, Advance).
- Hapus teks "saat ini pembelian" bila ada di FE.
- Matriks role (Settings > Roles): menu approval petty cash baru tampil otomatis dari `description`/`actions` API. `approvalGrants` pada detail role sudah mencakup grant petty cash.

## C. Halaman petty cash (Count, Reimbursement, Voucher, Advance)
- Ganti `approvalFlow` (array string) dan `approvalStage` (string `'BM'|'CF'|'FINANCE'`) dengan:
  - `approvalPlan[]`: `{name, mode, roles[{role, name}]}`
  - `approvalStage`: **angka** (index level), `null` bila selesai atau ditolak
  - `approvals[]`: `{level, role, by, at, note}`
- Pakai `pendingApprovers` dan `canDecide` dari API untuk label "Menunggu ..." dan untuk menampilkan tombol Approve/Reject. Jangan hitung sendiri berdasarkan level BM/CF. Format `pendingApprovers` berubah ke bentuk engine (nama level + role), bukan `[{level, label}]`.
- Tampilkan timeline approval dari `approvalPlan` + `approvals` (multi-level, mode ANY/ALL).
- Voucher dan Advance kini bisa multi-level. Field `approvedBy/At` dan `rejectedBy/At/rejectedReason` tetap ada (diisi dari level terakhir / penolak).
- Advance:
  - Tahap approval (`PENDING_APPROVAL`) memakai `PETTY_CASH_ADVANCE`.
  - Verifikasi Finance (`financeVerify`/`financeReject`) memakai `PETTY_CASH_ADVANCE_VERIFY`.
  - Verifikasi Custodian tidak berubah (tetap per-fund custodian).
- Voucher/Advance di bawah batas persetujuan per fund (`voucherApprovalThreshold`/`advanceApprovalThreshold`) auto-approve: status langsung `PENDING_REIMBURSE` (Voucher) / `APPROVED` (Advance), tanpa tombol approve.
- Field fund `voucherApprovalThreshold` / `advanceApprovalThreshold` **tetap ada** dan tetap menentukan apakah voucher/kasbon butuh approval. Yang berubah: siapa yang menyetujui kini dari rule, dan `minAmount` tiap tingkat rule menentukan tingkat tambahan untuk nominal besar.

## D. Permission
- Ganti `$can('JP-PC-APR' | 'JP-PC-APR-BM' | 'JP-PC-APR-CF', 'update')` untuk tombol approve/reject dengan `canDecide` dari API.
- Menu approval baru dipakai hanya untuk visibilitas menu / daftar "perlu disetujui", bukan penentu tombol.
- Menu lama `JP-PC-APR*` tetap ada di BE untuk kompatibilitas, tapi jangan dipakai lagi untuk gating approve.

## E. Error handling
Tetap tampilkan pesan untuk: `APPROVAL_LEVEL_FORBIDDEN` (kini membawa info level yang menunggu dari engine), `SOD_VIOLATION`, `NOT_CUSTODIAN`, `INVALID_STATE_TRANSITION`.

## F. Urutan rilis
1. BE rilis dengan migration (sementara masih menerima setting lama).
2. FE rilis (hapus toggle, adopsi `approvalPlan`/`canDecide`).
3. BE menghapus toleransi Joi untuk `isPropertyManagement`.

Selama jeda 1 ke 2, FE lama salah membaca `approvalStage` (kini angka). Disarankan rilis BE dan FE bersamaan.

## G. Uji manual
Ubah level di Alur Persetujuan, submit tiap jenis dokumen, pastikan tombol hanya muncul untuk role yang tepat, timeline benar, dan dokumen pending hasil migrasi tampil benar.
