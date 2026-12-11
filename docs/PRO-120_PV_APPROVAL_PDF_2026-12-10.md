# PRO-120: PV approval per site dan PDF PR/PV

## Approval Flow

`GET /v1/approval-rules?feature=PURCHASE` memuat langkah `PURCHASE_PAYMENT_VOUCHER` dengan `step.configurable=true`, `step.enabled` dan `rule.enabled`. Nilai awal untuk site baru dan site lama adalah `false`. Tingkat serta role approver tetap di `rule.levels`.

`PUT /v1/approval-rules/PURCHASE_PAYMENT_VOUCHER` menerima `{"enabled":true,"levels":[...]}` untuk mengaktifkan dan mengatur approver. `{"enabled":false}` mematikan approval untuk PV baru. PV yang sedang menunggu keputusan harus diselesaikan atau dibatalkan dahulu. Alur approval lain tetap wajib aktif.

| Keadaan site | Saat `POST /v1/purchase-payments` | Langkah berikutnya |
| --- | --- | --- |
| Approval PV nonaktif | `ISSUED` | `POST /:paymentId/pay` |
| Approval PV aktif | `DRAFT` | `POST /:paymentId/submit` → `approve` tiap tingkat → `issue` → `pay` |

`POST /v1/purchase-payments/:paymentId/reject` memerlukan `reason` dan mengubah PV ke `REJECTED`. Baris PR yang ditahan PV dilepas sehingga PV pengganti dapat dibuat. `approve` menerima `note` opsional. Hak approve/reject berasal dari menu `JP-PURCH-APR-PV` dan role pada Approval Flow. Finance memakai hak create/update menu `JP-PURCH-PAY` untuk membuat, submit, issue, dan bayar.

PV lama yang masih `DRAFT` sebelum fitur ini tetap dapat dibayar. Respons detail/list PV memuat `approvalRequired`, `approvalPlan`, `approvalStage`, `approvals`, `pendingApprovers`, `canDecide`, `issuedAt`, dan `issuedBy`.

## PDF

`GET /v1/purchase-payment-requests/:requestId/print` dan `GET /v1/purchase-payments/:paymentId/print` mengembalikan A4 landscape. Untuk rincian normal, halaman pertama berisi identitas dan tabel penerima; halaman kedua berisi ringkasan dan QR tanda tangan. PR menampilkan snapshot saldo saat pengajuan (`fundingBalanceAtSubmit`) dan jurnal pemindahbukuan terkait. PR lama yang belum punya snapshot diberi label **saldo saat dicetak**. PV menampilkan jumlah ke penerima, biaya admin jika ada, total keluar rekening, referensi, bukti, dan jurnal bank keluar. Tanda tangan PV berasal dari penerbit serta tingkat approval yang benar-benar tercatat; jika approval nonaktif, hanya penerbit.

FE perlu menyediakan sakelar approval PV di Settings > Approval Flow, tombol sesuai status PV, dan unduh PDF dari endpoint BE. PDF dokumen yang ditolak atau dibatalkan diberi watermark. QR mengarah ke halaman verifikasi web yang kini mengenali model PV.
