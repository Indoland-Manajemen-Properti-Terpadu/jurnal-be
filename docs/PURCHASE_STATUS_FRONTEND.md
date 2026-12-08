# Handoff Frontend: Penyeragaman Status & Warna Modul Pembelian

Dokumen ini merangkum perubahan API pada `jurnal-be` serta penyesuaian yang perlu dilakukan di frontend (`accounting` / `accounting-purchase-align`) agar selaras dengan **Peta Status Pembelian**.

---

## 1. Perubahan dari Backend (`jurnal-be`)

### A. FPPBJ (`GET /v1/purchase-requests`)
Field `statusLabel` pada response API sudah diperbarui:
- `SUBMITTED`: **`Menunggu verifikasi`** *(sebelumnya: "Diajukan")*
- `VERIFIED`: **`Menunggu pengadaan`** *(sebelumnya: "Diverifikasi")*
- Status lainnya tetap: `DRAFT` ("Draf"), `RETURNED` ("Dikembalikan"), `IN_PROCUREMENT` ("Dalam pengadaan"), `COMPLETED` ("Selesai"), `CANCELLED` ("Dibatalkan").

### B. PO / SPK (`GET /v1/purchase-orders`)
1. **`statusLabel` dibedakan antara PO (barang) dan SPK (`isService: true`)**:
   - `PARTIAL_RECEIVED`: PO = **`Diterima sebagian`**, SPK = **`Dikerjakan sebagian`**
   - `RECEIVED`: PO = **`Diterima penuh`**, SPK = **`Selesai dikerjakan`**
2. **Status per Item SPK (`items[].status` & `items[].statusLabel`)**:
   Untuk pesanan dengan `isService: true`, setiap elemen di `items[]` sekarang mengembalikan `status` dan `statusLabel` langsung dari backend:
   | `items[].status` | `items[].statusLabel` | Kondisi |
   |---|---|---|
   | `BILLED` | `Sudah difaktur` | Seluruh kuantitas baris sudah tercakup faktur terverifikasi |
   | `UNBILLED` | `Belum difaktur` | Kuantitas BAPP yang disetujui belum seluruhnya tercakup faktur terverifikasi |
   | `WAITING_BILL` | `Menunggu tagihan` | SPK tanpa BAPP (`withReceipt: false`) atau `billOnly`, belum ditagih |
   | `PENDING_APPROVAL` | `Menunggu approval` | BAPP sedang menunggu persetujuan |
   | `BAPP_REJECTED` | `BAPP ditolak` | BAPP yang terakhir diajukan untuk baris itu ditolak |
   | `WAITING_BAPP` | `Menunggu BAPP` | Pekerjaan belum diserahterimakan |

### C. Penerimaan FPB / BAPP (`GET /v1/goods-receipts`)
1. **"Dikonfirmasi" dihapus dari tampilan**:
   - DB `status` tetap `POSTED`, namun API sekarang mengembalikan **`displayStatus`** (`UNBILLED` | `BILLED` | `PENDING_APPROVAL` | `REJECTED` | `VOID`) dan **`statusLabel`**:
     - `UNBILLED`: **`Belum difaktur`**
     - `BILLED`: **`Sudah difaktur`**
     - `PENDING_APPROVAL`: **`Menunggu approval`**
     - `REJECTED`: **`Ditolak`**
     - `VOID`: **`Dibatalkan`**
2. **Filter Status (`GET /v1/goods-receipts?status=...`)**:
   - Mendukung filter `UNBILLED`, `BILLED`, `PENDING_APPROVAL`, `REJECTED`, `VOID` maupun alias bahasa Indonesia: `belum_difaktur`, `sudah_difaktur`, `draf`, `ditolak`, `dibatalkan` (boleh array/multiple).
   - Status faktur dihitung dari faktur terverifikasi. Jika `billable=true` juga dikirim, hasil harus cocok dengan filter status dan punya sisa kuantitas yang dapat difaktur setelah reservasi faktur draf.

### D. Payment Request (`GET /v1/purchase-payment-requests`)
Field `statusLabel` pada response API sudah diperbarui:
- `APPROVED`: **`Menunggu PV`** *(sebelumnya: "Siap diterbitkan PV")*
- `PROCESSED`: **`Menunggu pembayaran`** *(sebelumnya: "PV terbit")*

---

## 2. Pekerjaan yang Perlu Dilakukan di Frontend

1. **Update Kamus Status (`src/lib/purchase/format.ts`)**:
   - Perbarui `PR_STATUS`, `PO_STATUS` (sediakan varian label SPK atau utamakan `doc.statusLabel` dari API), `GR_STATUS`, dan `PAYREQ_STATUS`.
   - Untuk Penerimaan (`GoodsReceipt`), gunakan `gr.displayStatus ?? gr.status` sebagai kunci badge agar `UNBILLED` dan `BILLED` mendapat warna yang berbeda (`cyan` vs `green`), bukan selalu `POSTED`.
   - Pada tab daftar Penerimaan (`/purchase/receipts`), satukan menjadi satu kolom **"Status"** (menggantikan kolom "Faktur" bila masih terpisah) dan tambahkan filter dropdown status dengan opsi:
     - `belum_difaktur` ("Belum difaktur")
     - `sudah_difaktur` ("Sudah difaktur")
     - `draf` ("Menunggu approval")
     - `ditolak` ("Ditolak")
     - `dibatalkan` ("Dibatalkan")
   - Pada tabel penerimaan di detail PO/SPK, tampilkan badge menggunakan `displayStatus` & `statusLabel` yang sama.

2. **Tampilkan Status Per Item SPK (`OrderItems.svelte` / Detail SPK)**:
   - Untuk `po.isService === true`, render badge status baris menggunakan `item.status` dan `item.statusLabel` yang sudah dikirim backend.

3. **Penyeragaman Warna Badge (8 Aturan Warna)**:
   Pastikan `TONE_CLASS` mendukung mapping warna sesuai prinsip *"siapa yang harus bertindak sekarang"*:
   - **Oranye** (`amber`/`orange`): Tim sendiri harus bertindak (`Menunggu verifikasi`, `Menunggu pengadaan`, `Menunggu approval`, `Menunggu uang muka`, `Menunggu PV`, `Menunggu pembayaran`, `Dikembalikan`, `Faktur uang muka belum dicatat`, `Uang muka belum dibayar`, `Belum dibayar` pada Faktur/PV).
   - **Biru** (`blue`): Berjalan, bola di vendor (`Dalam pengadaan`, `Menunggu penerimaan`, `Diterima sebagian`, `Dikerjakan sebagian`, `Menunggu tagihan`, `Menunggu BAPP`).
   - **Cyan** (`cyan`/`teal`): Beres di lapangan, tinggal administrasi (`Disetujui` pengadaan, `Diterima penuh`, `Selesai dikerjakan`, `Ditagih penuh`, `Belum difaktur`).
   - **Hijau** (`green`): Tuntas (`Selesai`, `Sudah difaktur`, `Lunas`, `Dibayar`, `Uang muka lunas`).
   - **Merah** (`red`): Tidak akan berjalan / bermasalah (`Dibatalkan`, `Ditolak`, `BAPP ditolak`, `Jatuh tempo`).
   - **Slate** (`slate`): Dihentikan setelah sebagian berjalan (`Ditutup` pada PO/SPK).
   - **Abu** (`gray`): Belum berjalan / pengecualian netral (`Draf`, `Uang muka dibatalkan`).
   - **Ungu** (`purple`): Diparkir menunggu waktu (`Masa pemeliharaan`).

4. **Copywriting & Detail Lainnya**:
   - Pada rincian Payment Request untuk peran selain Finance, ubah teks `"Pembayaran oleh Finance"` menjadi **`"PV diterbitkan oleh Finance"`**.
   - Pada riwayat approval (`PurchaseFlow` / `ApprovalTrail`), pastikan warna badge `"Dikembalikan"` adalah **oranye** dan `"Dibatalkan"` adalah **merah** (bukan terbalik).
