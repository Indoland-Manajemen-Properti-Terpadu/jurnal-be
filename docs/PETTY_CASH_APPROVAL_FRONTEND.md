# Petty Cash: Approval Fleksibel (Panduan untuk Tim Frontend)

Dokumen ini untuk tim frontend produksi. Semua yang perlu diketahui ada di sini, tanpa perlu membaca kode backend.

## 1. Ringkasan perubahan

Approval dan verifikasi petty cash tidak lagi hardcode (Building Manager, Chief Finance, Finance). Admin mengatur level dan role approver di **Pengaturan > Alur Persetujuan** (`/approval-rules`), mekanismenya sama dengan modul pembelian. Setting `isPropertyManagement` **dihapus**.

Dokumen yang terdampak (semuanya di base path `/v1/petty-cash`):

| Dokumen | Langkah di Alur Persetujuan | Default |
| --- | --- | --- |
| Opname (Count) | `PETTY_CASH_COUNT` | Building Manager, lalu Chief Finance |
| Reimbursement | `PETTY_CASH_REIMBURSEMENT` | Building Manager, lalu Chief Finance |
| Voucher | `PETTY_CASH_VOUCHER` | Accountant (Finance) |
| Kasbon (persetujuan pengajuan) | `PETTY_CASH_ADVANCE` | Accountant (Finance) |
| Kasbon (verifikasi Finance atas pertanggungjawaban) | `PETTY_CASH_ADVANCE_VERIFY` | Accountant (Finance) |

Yang **tidak** berubah:
- Verifikasi **custodian** kasbon tetap per fund (hanya custodian fund itu), tidak masuk Alur Persetujuan.
- Field fund `voucherApprovalThreshold` dan `advanceApprovalThreshold` **tetap ada** dan tetap menentukan apakah voucher/kasbon butuh approval. Di bawah batas: voucher langsung `PENDING_REIMBURSE`, kasbon langsung `APPROVED`, tanpa tombol approve. Yang berubah hanya siapa yang menyetujui (dari aturan) dan `minAmount` per level aturan untuk nominal besar.
- Pemisahan tugas (pembuat, penyetuju, pencair harus orang berbeda) tetap ditegakkan backend.

Perubahan yang merusak (breaking), harus ditangani FE:
1. `approvalStage` berubah dari **string** (`'BM' | 'CF' | 'FINANCE'`) menjadi **angka** (index level) atau `null`.
2. `approvalFlow` (array string) dihapus, diganti `approvalPlan`.
3. Bentuk `pendingApprovers` berubah (lihat bagian 3).
4. Voucher dan Advance kini juga berjenjang (multi-level).
5. Permission approve/reject berpindah ke menu baru (bagian 5).
6. Field `isPropertyManagement` dihapus dari setting umum.

## 2. Menu (permission) baru

| Menu ID | Nama | Dipakai untuk |
| --- | --- | --- |
| `JP-PC-APR-CNT` | Persetujuan Opname | approve/reject opname |
| `JP-PC-APR-RMB` | Persetujuan Reimbursement | approve/reject reimbursement |
| `JP-PC-APR-VCH` | Persetujuan Voucher | approve/reject voucher |
| `JP-PC-APR-ADV` | Persetujuan Kasbon | approve/reject pengajuan kasbon |
| `JP-PC-APR-AVF` | Verifikasi Kasbon Finance | finance-verify/finance-reject kasbon, dan isi akun beban settlement |

Hak yang dipakai hanya `read` dan `update`. Menu lama `JP-PC-APR`, `JP-PC-APR-BM`, `JP-PC-APR-CF` masih ada di katalog (berlabel "(lama)") tetapi **tidak dipakai route lagi**. Jangan dipakai untuk menampilkan atau menyembunyikan apa pun.

Hak menu di atas diberikan otomatis lewat Alur Persetujuan: role yang dimasukkan ke sebuah level aturan akan memegang menu terkait. Matriks role (Pengaturan > Roles) menampilkan menu baru otomatis dari `description` dan `actions` yang dikirim API.

## 3. Bentuk data di response

Semua dokumen (opname, reimbursement, voucher, kasbon) memuat field berikut di response detail, daftar, dan hasil approve/reject:

```json
{
  "approvalPlan": [
    { "name": "Building Manager", "mode": "ANY", "roles": [{ "role": "65f...a1", "name": "Building Manager" }] },
    { "name": "Chief Finance",    "mode": "ANY", "roles": [{ "role": "65f...b2", "name": "Chief Finance" }] }
  ],
  "approvalStage": 1,
  "approvals": [
    { "level": 0, "role": "65f...a1", "by": "65f...u1", "at": "2026-11-10T08:00:00.000Z", "note": "OK" }
  ],
  "pendingApprovers": [
    { "level": 1, "name": "Chief Finance", "mode": "ANY",
      "roles": [{ "id": "65f...b2", "name": "Chief Finance", "approved": false }] }
  ],
  "canDecide": true
}
```

Arti field:
- `approvalPlan[]`: salinan level aturan saat dokumen diajukan. Mengubah aturan sesudahnya **tidak** mengubah dokumen yang sudah diajukan.
  - `mode`: `ANY` (salah satu role cukup) atau `ALL` (semua role harus setuju).
- `approvalStage`: index level (mulai 0) yang sedang ditunggu. `null` bila tidak ada yang ditunggu (belum diajukan, sudah selesai, atau ditolak).
- `approvals[]`: persetujuan yang sudah masuk. `level` adalah index di `approvalPlan`, `role` adalah role level itu yang dipakai.
- `pendingApprovers[]`: level yang masih ditunggu, berurutan (elemen pertama = giliran sekarang). Untuk mode `ALL`, `roles[].approved` menunjukkan role mana yang sudah setuju. Kosong `[]` bila tidak ada yang ditunggu. **Gunakan ini untuk label "Menunggu ...".**
- `canDecide`: apakah user yang login boleh approve/reject dokumen ini sekarang. **Gunakan ini untuk menampilkan tombol Approve/Reject.**

Catatan `canDecide`:
- Flag memperhitungkan pembuat/pengaju, petugas pemeriksa, dan penyetuju tingkat sebelumnya sesuai jenis dokumen. Tanpa `fund.singleUserOverride`, pelaku yang wajib terpisah mendapat `false`, sama dengan penolakan API saat approve.
- `singleUserOverride: true` adalah pengecualian pemisahan tugas yang sengaja diaktifkan admin per dana. Pengguna tetap harus memegang role pada tingkat yang sedang menunggu; penggunaannya dicatat sebagai `SOD_OVERRIDE`. Jangan memblokir pengaju secara mutlak di FE bila flag dari detail mengizinkan. Untuk melarang persetujuan sendiri, nonaktifkan opsi ini pada dana.
- `canVerify` kasbon khusus tahap Finance (`CUSTODIAN_VERIFIED`). Tombol verifikasi custodian pada `SETTLEMENT_SUBMITTED` mengikuti pemegang dana dan hak `JP-PC-CST:update`, bukan `canVerify`.
- Ada di response **detail** keempat dokumen, dan di **daftar kasbon**.
- Pada daftar opname, reimbursement, dan voucher `canDecide` tidak dihitung. Untuk tombol di daftar, ambil dari detail, atau tampilkan hanya label dari `pendingApprovers`.
- Field tanggal dan alasan penolakan memakai field penolakan yang sudah ada di tiap dokumen (`rejectedAt`, `rejectedBy`, alasan). Field `approvedBy/approvedAt` tetap ada (diisi dari level terakhir).

### Khusus Kasbon (Advance): dua tahap

Kasbon punya dua tahap berbasis aturan:

1. **Persetujuan pengajuan** (status `PENDING_APPROVAL`), aturan `PETTY_CASH_ADVANCE`. Memakai field di atas. `canDecide` hanya `true` pada status ini.
2. **Verifikasi Finance** atas pertanggungjawaban (status `CUSTODIAN_VERIFIED`), aturan `PETTY_CASH_ADVANCE_VERIFY`. Field tambahan:
   - `verifyPlan[]`, `verifyStage`, `verifications[]`, `pendingVerifiers[]` (bentuk sama dengan `approvalPlan`, `approvalStage`, `approvals`, `pendingApprovers`).
   - `canVerify`: apakah user boleh finance-verify/finance-reject sekarang. Gunakan untuk tombol Verifikasi Finance.
   - Pada status `CUSTODIAN_VERIFIED`, `pendingApprovers` **berisi tahap verifikasi Finance** (sama dengan `pendingVerifiers`), jadi satu field cukup untuk label "Menunggu ...".

Alur status kasbon: ajuan, approval (bila lewat threshold), pencairan oleh custodian, peminta mengajukan pertanggungjawaban, **verifikasi custodian** (tetap per fund), **verifikasi Finance** (aturan), selesai.

## 4. Endpoint yang berubah perilakunya

Path tidak berubah. Yang berubah: siapa yang boleh memanggil dan sifat berjenjangnya.

| Endpoint | Menu yang dibutuhkan | Catatan |
| --- | --- | --- |
| `POST /counts/:id/approve`, `/reject` | `JP-PC-APR-CNT` (update) | Berjenjang. Panggil sekali per level, oleh orang berbeda |
| `POST /reimbursements/:id/approve`, `/reject` | `JP-PC-APR-RMB` (update) | Berjenjang |
| `POST /vouchers/:id/approve`, `/reject` | `JP-PC-APR-VCH` (update) | Berjenjang. Buku kas (OUT) baru dibuat di level terakhir |
| `POST /advances/:id/approve`, `/reject` | `JP-PC-APR-ADV` (update) | Berjenjang |
| `POST /advances/:id/finance-verify`, `/finance-reject` | `JP-PC-APR-AVF` (update) | Berjenjang (aturan `PETTY_CASH_ADVANCE_VERIFY`) |
| `PATCH /advances/:id/settlement-accounts` | custodian fund, atau `JP-PC-APR-AVF` | Sebelumnya `JP-PC-APR` |

Status dokumen **baru berubah di level terakhir**. Selama masih ada level tersisa, dokumen tetap pada status menunggu dan `approvalStage` naik ke level berikutnya. Setelah setiap approve, response memuat `approvalStage`, `pendingApprovers`, dan `canDecide` terbaru.

Menu approval (bagian 2) cukup dipakai untuk **visibilitas menu atau daftar "perlu disetujui"**, bukan untuk menentukan tombol. Tombol mengikuti `canDecide` dan `canVerify` dari API.

## 5. Yang perlu dikerjakan FE

### A. Setting umum
- Hapus toggle `isPropertyManagement` dan fieldnya dari payload `PUT /v1/settings/general-settings`.
- Selama masa transisi backend masih menerima dan mengabaikan field itu (tidak error), tetapi jangan dikirim lagi. Penerimaan ini akan dihapus pada rilis berikutnya.

### B. Pengaturan > Alur Persetujuan
- Halaman bersifat generik (sudah dipakai pembelian). Pastikan fitur `PETTY_CASH` tampil: `GET /v1/approval-rules?feature=PETTY_CASH` mengembalikan 5 langkah di atas (label dari API).
- Input `minAmount` per level hanya muncul bila langkah `supportsAmount` (Voucher, Kasbon). Level pertama wajib `minAmount` 0.
- Simpan dengan `PUT /v1/approval-rules/:key` (butuh menu `JP-SETT-AF` update). Body: `{ "levels": [{ "name", "mode", "roles": ["<roleId>"], "minAmount" }] }`, 1 sampai 5 level. Pilihan role: `GET /v1/approval-rules/roles`.
- Hapus teks "saat ini pembelian" bila ada.

### C. Halaman petty cash (opname, reimbursement, voucher, kasbon)
- Berhenti membaca `approvalFlow` dan `approvalStage` bertipe string. Pakai `approvalPlan`, `approvalStage` (angka atau `null`), `approvals`.
- Label "Menunggu ..." dari `pendingApprovers` (nama level dan role). Jangan menghitung sendiri berdasarkan BM/CF.
- Tombol Approve/Reject dari `canDecide`. Pada kasbon, tombol Verifikasi Finance dari `canVerify`.
- Tampilkan timeline approval dari `approvalPlan` dan `approvals` (multi-level, mode ANY/ALL). Dokumen lama hasil migrasi tampil dengan format yang sama.
- Voucher dan kasbon kini bisa berjenjang: pastikan UI tidak mengasumsikan satu langkah.
- Form fund: field `voucherApprovalThreshold` dan `advanceApprovalThreshold` **tetap dipertahankan**.

### D. Permission
- Ganti semua `$can('JP-PC-APR' | 'JP-PC-APR-BM' | 'JP-PC-APR-CF', ...)` untuk tombol approve/reject dengan `canDecide` (dan `canVerify`).
- Tambahkan konstanta menu baru (bagian 2) untuk visibilitas menu atau daftar persetujuan.

### E. Error handling
Tampilkan pesan yang bermakna untuk kode error (di `data.errorCode`):
- `APPROVAL_LEVEL_FORBIDDEN` (403): user tidak memegang role level yang sedang ditunggu. Response membawa `approvalStage` level yang menunggu.
- `SOD_VIOLATION`: pelanggaran pemisahan tugas (mis. penyetuju = pembuat).
- `NOT_CUSTODIAN`: aksi khusus custodian fund.
- `INVALID_STATE_TRANSITION`: dokumen tidak sedang menunggu approval, atau statusnya sudah berubah.
- Saat diajukan, dokumen bisa ditolak 400 bila aturan langkahnya belum punya level (mis. admin menghapus semua level). Tampilkan pesannya.

## 6. Data lama dan migrasi

Backend menjalankan migrasi saat startup:
- Aturan petty cash dibuat otomatis per site. Site yang sebelumnya `isPropertyManagement = false` diseed ke satu level Finance saja untuk opname dan reimbursement, sehingga perilakunya tidak berubah. Site lainnya mendapat Building Manager lalu Chief Finance.
- Dokumen yang **sedang menunggu** (opname, reimbursement lama; voucher dan kasbon `PENDING_APPROVAL`; kasbon `CUSTODIAN_VERIFIED`) dikonversi ke `approvalPlan`, `approvalStage` (angka), dan `approvals`. Riwayat approval yang sudah masuk dipertahankan.
- Dokumen yang sudah final tidak diubah.
- Role custom yang dulu memegang menu lama `JP-PC-APR*` ikut dimasukkan ke level aturan default saat aturan dibuat. Admin tetap sebaiknya memeriksa hasilnya di Alur Persetujuan, karena hak approve kini mengikuti aturan.

## 7. Urutan rilis

1. Backend rilis dengan migrasi (masih menerima field `isPropertyManagement` dari FE lama).
2. FE rilis (hapus toggle, adopsi `approvalPlan`, `pendingApprovers`, `canDecide`).
3. Backend menghapus toleransi `isPropertyManagement` (rilis terpisah berikutnya).

**Rilis backend dan frontend sebaiknya bersamaan.** Selama FE lama masih aktif setelah backend rilis, halaman petty cash FE lama salah membaca `approvalStage` (kini angka) dan tombol approve lama (berdasarkan menu lama) tidak berfungsi.

## 8. Uji manual yang disarankan

1. Di Alur Persetujuan, ubah level tiap langkah petty cash (tambah level, ganti role, mode ALL, `minAmount` untuk voucher dan kasbon).
2. Ajukan tiap jenis dokumen. Pastikan `approvalPlan` sesuai aturan dan label "Menunggu ..." benar.
3. Pastikan tombol approve/reject hanya muncul untuk role yang tepat (`canDecide`), dan hilang setelah level selesai.
4. Approve berjenjang sampai akhir, lalu cek status akhir dan efek sampingnya: buku kas voucher OUT di level terakhir, opname menggantikan opname lain (SUPERSEDED), kasbon yang `APPROVED`.
5. Kasbon: lewati custodian verify, lalu cek `pendingApprovers` dan `canVerify` pada tahap Finance.
6. Dokumen yang sedang pending sebelum rilis tampil benar setelah migrasi.
7. Pelanggaran pemisahan tugas dan akses tanpa hak menampilkan pesan error yang benar.
