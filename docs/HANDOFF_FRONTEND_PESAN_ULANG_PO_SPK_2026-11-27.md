# Handoff frontend: Pesan Ulang PO/SPK

**Untuk:** tim frontend `accounting`

**Tanggal:** 27 November 2026
**Rujukan produk:** [Catatan fitur](https://claude.ai/artifact/QjyhKJnySB8FVQHHuqxh5u) dan [prototipe Pembelian](https://jurnalproapps.vercel.app/#pembelian/tab/orders)

## Hasil yang diharapkan

Accounting dapat membuat PO/SPK baru dari PO/SPK berstatus `COMPLETED`, dengan vendor, termin, gudang, dan daftar item sumber tetap. Pengguna memilih item serta mengubah **qty** dan **harga satuan**. Jika salah satu harga satuan naik atau total baru melebihi total sumber, alasan wajib diisi. PO/SPK baru langsung terbentuk dengan status `PENDING_APPROVAL`, tetapi belum berlaku sampai semua tingkat persetujuan selesai. Sesudah disetujui, penerimaan, faktur, dan pembayaran memakai alur PO/SPK biasa.

Kontrak bertermin atau berkala tampil di pemilih sebagai baris nonaktif dengan alasan. Pesan ulang boleh diajukan lebih dari sekali dari sumber yang sama; jika ada pesanan ulang aktif, tampilkan peringatan pesanan ganda tanpa memblokir pengajuan.

## Pekerjaan antarmuka

| Layar | Perilaku |
| --- | --- |
| Tab Pesanan | Menu **Buat Pesanan** berisi **Pesanan baru** dan **Pesan ulang**. Di aplikasi saat ini PO/SPK baru dibuat otomatis setelah pengadaan disetujui; jelaskan hal itu pada pilihan Pesanan baru. Sediakan juga titik masuk Pesan ulang dari aksi baris PO/SPK selesai. |
| Pemilih sumber | Urut terbaru, cari nomor, vendor, barang, atau jasa. Tampilkan hanya pesanan selesai; baris dengan `canReorder: false` tetap tampil nonaktif bersama `reorderBlockReason`. Fokuskan kolom cari saat dibuka. |
| Form pesan ulang | Kunci vendor, termin, gudang, dan identitas item. Checkbox dan qty 0 sama-sama mengecualikan item. Tampilkan qty/harga lama, selisih harga per item, total lama, serta total baru dari endpoint pratinjau. Gunakan `precision` dari server untuk angka uang. |
| Detail PO/SPK baru | Buka setelah submit. Tampilkan status, sumber `reorderSourceRef`, FPPBJ awal `purchaseRequestRef`, alasan, harga sebelumnya, tahap dan riwayat approval. Saat menunggu/ditolak, jangan tampilkan aksi kirim, cetak, terima, tagih, atau uang muka. |
| Detail PO/SPK sumber | Tampilkan tautan **Dipesan ulang di** dari `reorderedOrders`. Pesanan ulang yang ditolak atau dibatalkan tidak masuk daftar ini. |
| Daftar approval dan Ringkasan | Tampilkan tugas **Setujui pesan ulang** (atau **Setujui pesan ulang, harga naik**) hanya untuk approver tingkat aktif. Dari tugas, buka detail PO/SPK baru. Di Alur Pembelian, tampilkan langkah **Approval pesan ulang** dari `reorderApproval`. |

## Kontrak API

Semua respons sukses memakai `{ "code": 200, "message": "...", "data": ... }` (submit memakai HTTP 201). ID pada path adalah ID PO/SPK, bukan ID FPPBJ. Semua request memakai auth dan site aktif seperti modul Pembelian lainnya.

| Metode dan path | Hak | Data penting |
| --- | --- | --- |
| `GET /v1/purchase-orders/reorder-sources?search=&page=1&limit=20` | read PO | `data.results[]`: `id`, `transactionNumber`, `transactionDate`, `isService`, `vendor`, `total`, `items[]`, `canReorder`, `reorderBlockReason`; `data.totalPages`, `totalResults`. `limit` maksimum 100. |
| `GET /v1/purchase-orders/:orderId` | read PO | Detail sumber atau PO baru; `canReorder`, `items[].reorderSelectable`, `reorderSourceRef`, `reorderedOrders`, `purchaseRequestRef`, `approvalPlan`, `approvalStage`, `pendingApprovers`, `canDecide`, `activityLog`. |
| `POST /v1/purchase-orders/:sourceId/reorder/preview` | `JP-PURCH.create` | Body `{ items, note? }`. Respons: total dan baris yang dihitung ulang, `sourceTotal`, `priceIncreased`, `totalIncreased`, `requiresReason`, `activeReorders`, `approvalPlan`, `approvalConfigurationError`, `precision`. Tidak menyimpan PO. |
| `POST /v1/purchase-orders/:sourceId/reorder` | `JP-PURCH.create` | Body `{ items, note?, idempotencyKey }`. HTTP 201; `data` adalah detail PO/SPK baru dengan status `PENDING_APPROVAL`. |
| `POST /v1/purchase-orders/:newOrderId/reorder/approve` | `JP-PURCH-APR-REORDER.update` | Body `{ approvalStage, note? }`; HTTP 200, detail terbaru. |
| `POST /v1/purchase-orders/:newOrderId/reorder/reject` | `JP-PURCH-APR-REORDER.update` | Body `{ approvalStage, reason }`; HTTP 200, detail `REJECTED`. |

Contoh `items` untuk pratinjau dan submit:

```json
[
  { "sourceItemId": "671f50a39c12345678900001", "quantity": 12, "unitPrice": 190000 },
  { "sourceItemId": "671f50a39c12345678900002", "quantity": 0, "unitPrice": 50000 }
]
```

`sourceItemId` berasal dari `GET /:orderId` → `items[]._id`. Jangan kirim item dengan `reorderSelectable: false`. Setidaknya satu item harus memiliki qty lebih dari 0; qty positif minimum 0,01. Harga tidak boleh negatif. `note` maksimal 2.000 karakter, wajib saat `requiresReason: true`. ID pesanan ulang baru ditentukan server.

## Approval, status, dan permission

- Tampilkan titik masuk dengan `$can(MENU.PURCHASE, 'create')`. Akses baca daftar/detail PO dapat berasal dari `MENU.PURCHASE` atau menu pembaca PO lain; endpoint tetap memeriksa hak di server.
- Tampilkan tombol **Setujui/Tolak** hanya jika `$can(MENU.PURCHASE_APPROVAL_REORDER, 'update') && detail.canDecide`. Kirim `approvalStage` dari detail terbaru. Angka ini berindeks nol. Nama tingkat, jumlah tingkat, mode `ANY`/`ALL`, dan approver berasal dari `approvalPlan` dan `pendingApprovers`; jangan menanam urutan peran di kode UI. Default site baru adalah Chief Finance lalu Building Manager, tetapi admin dapat mengubah alurnya.
- `PENDING_APPROVAL` berarti PO/SPK belum berlaku. Setelah approval terakhir server mengembalikan status reguler (`WAITING_ADVANCE`, `WAITING_RECEIPT`, atau `WAITING_BILL` menurut termin dan jenis pesanan). `REJECTED` berhenti dan menampilkan `rejectionReason`.
- Pada HTTP 409 saat keputusan, muat ulang detail karena tahap atau status sudah berubah. Pada 403, sembunyikan tindakan setelah hak dan detail segar diperoleh. Pada 400, tampilkan `message`; bila ada `data[].field`, tautkan ke input terkait.

## Idempotensi dan pratinjau

Buat `idempotencyKey` berupa UUID **sekali untuk satu pengajuan**. Jika respons submit hilang, ulangi payload dan UUID yang sama; server akan mengembalikan PO yang sama. UUID yang sama dengan payload berbeda ditolak 409. Buat UUID baru hanya untuk pengajuan baru.

Panggil pratinjau ulang ketika pilihan item, qty, atau harga berubah. Beri debounce dan abaikan respons request lama yang tiba setelah input terbaru. Nonaktifkan submit saat pratinjau sedang dimuat, tak ada item positif, ada `approvalConfigurationError`, atau alasan wajib masih kosong. Gunakan `preview.total`, bukan hitungan lokal, sebagai angka final di form.

## Kriteria penerimaan

1. PO selesai dan SPK sekali tagih bisa dipilih; kontrak termin/berkala tidak bisa dipilih dan memberi alasan.
2. Item baru tidak bisa ditambahkan; item nol tidak ikut PO baru; vendor, termin, gudang, dan jenis PO/SPK tetap dari sumber.
3. Harga naik dengan total turun tetap mewajibkan alasan. Qty naik hingga total naik juga mewajibkan alasan.
4. Pengajuan ganda menampilkan peringatan; retry UUID yang sama tidak membuat PO kedua.
5. Hanya approver tingkat aktif yang melihat aksi. Penolakan mewajibkan alasan. Sesudah approval terakhir, aksi operasional PO/SPK muncul sesuai status reguler.
6. Detail dan daftar menautkan PO baru ke sumber serta FPPBJ awal. PO ditolak tidak muncul dalam riwayat pesan ulang sumber.

Verifikasi backend saat handoff: `npm run check:permissions` lulus untuk 423 route; tes unit pesan ulang, status PO, dan engine approval lulus. Pemeriksaan tipe global frontend masih memuat empat error lama di file lain; file pesan ulang yang ditambahkan tidak menambah error tipe.
