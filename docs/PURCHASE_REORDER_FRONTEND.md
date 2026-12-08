# Handoff frontend Pesan Ulang PO dan SPK

Pesan Ulang membuat PO/SPK baru dari pesanan selesai untuk vendor yang sama. Pengajuan terhubung ke FPPBJ awal dan mulai berlaku setelah seluruh tingkat persetujuan yang berlaku selesai. Konfigurasi ada di **Pengaturan → Alur Persetujuan → Pembelian → Pesan Ulang PO/SPK**.

[Spesifikasi Pesan Ulang](https://claude.ai/artifact/QjyhKJnySB8FVQHHuqxh5u) · [Prototipe Pesanan](https://jurnalproapps.vercel.app/#pembelian/tab/orders) · [Postman Accounting → All Features](https://go.postman.co/collection/30956136-e8bf2dec-4d61-4eaf-9669-100bd9b51f7c)

## Titik masuk dan formulir

- Di tab Pesanan, tampilkan **Pesanan baru** dan **Pesan ulang** dalam menu **Buat Pesanan**. Pertahankan alur Pesanan baru dari pengadaan yang sudah disetujui. Tampilkan pilihan yang kosong dalam keadaan nonaktif beserta alasannya.
- Buka pemilih dari **Buat Pesanan** atau **Buat baru** di Ringkasan. Fokuskan pencarian saat terbuka. Daftar bisa dicari berdasarkan nomor, vendor, nama barang, atau nama jasa. Tampilkan kontrak bertermin atau berkala sebagai baris nonaktif dengan `reorderBlockReason` dan arahkan pengguna ke permintaan baru.
- Dari detail atau menu aksi baris, pengguna dapat langsung membuka formulir dari pesanan yang memiliki `canReorder: true`. Seluruh titik masuk memerlukan hak `JP-PURCH.create`.
- Kunci vendor, termin pembayaran, gudang, dan item sumber. Hanya kuantitas dan harga satuan item terpilih yang dapat diubah. Gunakan ID baris PO/SPK, `items[]._id`, untuk `sourceItemId`. Abaikan baris dengan `reorderSelectable: false`. Baris yang dicentang dengan qty 0 dianggap tidak dipilih.
- Tampilkan qty dan harga awal per baris, selisih harga satuan, total lama, serta total baru yang dihitung backend termasuk pajak. Saat `requiresReason` bernilai true, label berubah ke **Alasan kenaikan** dan wajib diisi. Saat false, catatan opsional. Tampilkan peringatan pesanan ganda bila `activeReorders` berisi pesanan terkait. Pengguna tetap boleh melanjutkan.
- Muat pratinjau lagi saat pilihan, qty, atau harga berubah. Tahan tombol submit ketika pratinjau sedang dimuat, item kosong, konfigurasi approval belum tersedia, atau alasan wajib belum diisi. Abaikan respons pratinjau lama yang tiba setelah input berubah. Setelah berhasil, buka detail baru dan segarkan tab Pesanan, FPPBJ, serta Ringkasan.

## Kontrak API

API memakai auth dan konteks site yang sama seperti pembelian lainnya. Ambil hasil dari `data` pada envelope `{ code, message, data }`.

| Metode dan path | Input | Respons |
| --- | --- | --- |
| `GET /v1/purchase-orders/reorder-sources` | `search`, `page`, `limit` (maksimum 100) | `{ results, page, limit, totalPages, totalResults }`. Hasil berisi PO/SPK selesai, termasuk yang memiliki `canReorder: false`. |
| `GET /v1/purchase-orders/:orderId` | ID sumber atau PO baru | Detail PO/SPK dan referensi Pesan Ulang. |
| `POST /v1/purchase-orders/:orderId/reorder/preview` | ID sumber dan `{ items, note? }` | `sourceTotal`, `total`, rincian harga, `precision`, `priceIncreased`, `totalIncreased`, `requiresReason`, `activeReorders`, `approvalPlan`, `approvalConfigurationError`. Baris pratinjau membawa `sourceItemId` dan `previousUnitPrice`. |
| `POST /v1/purchase-orders/:orderId/reorder` | ID sumber dan `{ items, note?, idempotencyKey }` | HTTP 201 dan detail PO/SPK baru. |
| `POST /v1/purchase-orders/:orderId/reorder/approve` | ID PO baru dan `{ approvalStage, note? }` | HTTP 200 dan detail terbaru. |
| `POST /v1/purchase-orders/:orderId/reorder/reject` | ID PO baru dan `{ approvalStage, reason }` | HTTP 200 dan detail berstatus `REJECTED`. |

Contoh body pengajuan. Pratinjau memakai body yang sama tanpa `idempotencyKey`.

```json
{
  "items": [
    { "sourceItemId": "671f50a39c12345678900001", "quantity": 12, "unitPrice": 190000 }
  ],
  "note": "Vendor menaikkan harga tinta",
  "idempotencyKey": "d77a6ffc-8ecb-49bb-add5-71f1dd5cfc3d"
}
```

Buat UUID satu kali per pengajuan. Pakai UUID dan payload yang sama jika jaringan putus atau respons hilang. Backend mengembalikan PO yang sama untuk pengulangan tersebut. UUID yang sudah dipakai dengan payload berbeda mengembalikan 409. Pengajuan baru memakai UUID baru. Setelah pengajuan yang hasilnya belum diketahui, ulangi payload lama dahulu agar PO yang mungkin sudah dibuat dapat dibuka kembali.

HTTP 400 mencakup sumber yang tidak memenuhi syarat, item yang salah, alasan wajib, atau flow yang belum dikonfigurasi. Tampilkan `message` dan petakan `data[].field` ke input jika tersedia. HTTP 403 berarti hak pengguna atau peran tingkat aktif tidak mengizinkan tindakan. HTTP 404 mencakup dokumen yang tidak ditemukan di site aktif. Pada 409 keputusan, muat ulang detail karena tingkat atau status sudah berubah.

## Approval dan jejak dokumen

- Tampilkan **Menunggu approval** untuk `PENDING_APPROVAL` dan **Ditolak** untuk `REJECTED`. Sembunyikan aksi pengiriman, cetak, penerimaan, tagihan, dan uang muka saat kedua status tersebut. Setelah approval terakhir, pakai status PO/SPK reguler yang dikembalikan backend.
- Gunakan `canDecide` pada detail untuk menampilkan **Setujui** dan **Tolak**. `approvalStage` berindeks nol dan wajib dikirim pada setiap keputusan. Tampilkan nama dan peran dari `pendingApprovers` serta status setiap peran untuk tingkat `ALL`. Jumlah tingkat berasal dari `approvalPlan.length`. Jangan menyalin urutan peran prototipe ke UI.
- Detail baru memuat `reorderSourceRef`, `purchaseRequestRef`, `reorder.note`, `reorder.sourceTotal`, `reorder.priceIncreased`, `reorder.totalIncreased`, `previousUnitPrice` per baris, `activityLog`, dan `rejectionReason` jika ditolak. Tampilkan sumber di bawah nomor PO baru pada daftar dan sebagai tautan di detail. Tampilkan daftar **Dipesan ulang di** dari `reorderedOrders` pada detail sumber. Daftar sumber mengecualikan pesanan ulang yang ditolak atau dibatalkan.
- Ringkasan mengirim tugas **Setujui pesan ulang** atau **Setujui pesan ulang, harga naik** ke approver aktif melalui `GET /v1/purchase-dashboard/actions`. Buka detail memakai `target.type === "purchaseOrder"` dan `target.id`.
- Di Alur Pembelian, gantikan langkah Pengadaan untuk PO pesan ulang dengan **Approval pesan ulang**. `GET /v1/purchase-dashboard/chain` menyertakan `reorderSource` dan `reorderApproval` di referensi pesanan terkait. FPPBJ menampilkan PO baru di `purchaseOrderRefs` dan berstatus efektif **Dalam pengadaan** selama masih ada pesan ulang aktif. `readyForOrder` tetap mengikuti alur pengadaan FPPBJ.

## Skenario penerimaan

| Skenario | Hasil yang diperiksa |
| --- | --- |
| PO selesai dan SPK sekali tagih | Muncul di pemilih, bisa dibuka dari tiap titik masuk, dan mempertahankan vendor, gudang, termin, dan jenis dokumen. |
| SPK termin atau berkala | Muncul dengan alasan nonaktif. Pengajuan langsung melalui API ditolak. |
| Satu item dikeluarkan | Total dihitung ulang, dan PO baru hanya berisi pilihan yang valid beserta biaya sistem yang berlaku. |
| Harga satuan naik, qty turun | Alasan tetap wajib meskipun total turun. Qty naik dengan total lebih tinggi juga mewajibkan alasan. |
| Submit berulang dengan UUID sama | Satu PO terbentuk, termasuk saat dua request bersamaan. |
| Flow diatur ulang atau menggunakan `ALL` | UI mengikuti tahap dan peran dari server. Approval terakhir mengaktifkan PO. Tingkat dari form yang kedaluwarsa memicu muat ulang. |
| Penolakan | Alasan muncul, tindakan lanjutan terkunci, dan PO tidak masuk riwayat pesan ulang pada sumber. |
| Pesan ulang kedua saat pengajuan pertama aktif | Formulir memperingatkan pengguna dan menampilkan tautan pesanan yang masih berjalan. |
| Jejak dan pemenuhan | FPPBJ serta dokumen sumber tertaut. Setelah aktif, penerimaan dan tagihan mengikuti aturan reguler PO/SPK. |

## Konfigurasi di lingkungan tujuan

Saat rilis backend, sinkronkan katalog menu dan hak akses melalui prosedur migrasi repo agar menu `JP-PURCH-APR-REORDER` tersedia. Site baru memakai konfigurasi awal Chief Finance lalu Building Manager bila peran tersebut tersedia. Site dapat mengubah peran, ambang nominal, dan mode tingkat melalui Pengaturan. Jika nominal pengajuan tidak memiliki tingkat yang berlaku, API mengembalikan pesan bahwa flow perlu dikonfigurasi.
