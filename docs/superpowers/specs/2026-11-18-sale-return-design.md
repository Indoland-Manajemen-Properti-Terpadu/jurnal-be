# Retur Penjualan (saleReturn): design dan rencana

Tanggal: 2026-11-18. Acuan: jurnalproapps.vercel.app/#penjualan/tab/returns. Disetujui user: pemakaian saldo kredit di faktur lain **ditunda** ke langkah berikutnya.

## Maksud

Koreksi tagihan atas faktur yang sudah terbit. Retur mengoreksi satu faktur, harga dan pajak ikut faktur. Penyelesaian: **potong tagihan** (mengurangi sisa tagihan faktur, kelebihannya jadi kredit pelanggan) atau **kredit pelanggan** (seluruhnya jadi saldo kredit). Tidak ada pengembalian uang tunai.

## Tujuan

- API `/v1/sale-returns`: buat (draf), ubah draf, lihat, daftar (KPI, tab), terbitkan, batalkan.
- Jurnal saat terbit (kebalikan jurnal faktur untuk bagian yang diretur) dan pengaruh ke faktur.
- Frontend: daftar, pilih faktur, form 3 langkah (Informasi, Baris Diretur, Penyelesaian), detail, aksi "Buat Retur" di menu faktur.
- Permission `JP-SALES-RETURN`.

## Bukan tujuan

- Memakai saldo kredit untuk melunasi faktur lain (langkah berikutnya). Saldo kredit hanya tercatat dan ditampilkan.
- Pengembalian uang tunai, lampiran, cetak PDF, dan maker-checker.
- Laporan per produk tidak memperhitungkan retur (baris faktur tidak diubah).

## Desain

**Model `SaleReturn`:** `site`, `transactionNumber` (tipe nomor `saleReturn`, default `RTR-<tahun>-<5 digit>`), `transactionDate`, `customer`, `sale` (faktur sumber), `reason` (salah tagih, jasa tidak jadi dilaksanakan, komplain kualitas, barang dikembalikan, lainnya), `settlement` (`REDUCE_INVOICE` | `CUSTOMER_CREDIT`), `memo`, `items[]` (`saleItem`, `product`, `description`, `quantity`, `amount`, `discountAmount`, `taxAmount`, `withholdingAmount`), total `amount`, `discountAmount`, `net`, `taxAmount`, `withholdingAmount`, `finalAmount` (piutang yang dibalik), `appliedToInvoice`, `creditRemaining`, `creditUsed` (selalu 0 sampai langkah berikutnya), `status` (`DRAFT`, `POSTED`, `VOID`), `journalTransaction`, `postedAt`, `postedBy`, `voidReason`, soft delete.

**Status tampilan:** DRAFT = Draf; POSTED dengan `creditRemaining > 0` = Terbit; POSTED tanpa kredit tersisa = Selesai; VOID = Dibatalkan.

**Hitungan murni (`saleReturn.calc.js`):** tiap baris diambil proporsional qty dari baris faktur (`amount`, `discountAmount`, `taxAmount`, `withholdingAmount`), dengan pembulatan kumulatif seperti `purchaseReturn.calc` supaya retur bertahap menjumlah tepat ke baris faktur. Qty retur tidak boleh melebihi qty faktur dikurangi `returnedQty`. `finalAmount = amount - discountAmount + taxAmount - withholdingAmount`. `splitSettlement`: potong tagihan -> `applied = min(finalAmount, sisa faktur)`, kredit = sisanya; kredit pelanggan -> `applied = 0`, kredit = `finalAmount`.

**Terbit (satu transaksi):** hitung ulang dari faktur sekarang; periode akuntansi harus terbuka. Jurnal = `buildSaleItemJournalLines` tiap baris diretur dengan debit dan kredit ditukar (debit pendapatan dan pajak, kredit diskon, PPh, dan piutang). Bila ada kredit: debit piutang dan kredit akun `sales_overpayment` sebesar kredit. Faktur: `returnedQty` baris bertambah; bila `applied > 0`: `finalAmount` dan sisa tagihan berkurang (cara yang sama dengan penyesuaian pengurangan yang ada, sehingga pembayaran berikutnya tetap konsisten), `returnedAmount` bertambah, status faktur dihitung ulang (Lunas bila sisa 0).

**Batalkan:** draf langsung VOID; yang terbit hanya bila kredit belum dipakai: jurnal dibalik (`voidJournalTransaction`), qty dan nilai dikembalikan ke faktur.

**Faktur:** hanya faktur terbit (bukan draf dan bukan void) yang bisa diretur. Faktur yang punya retur terbit tidak bisa di-void (batalkan retur dulu). Field baru di faktur: `returnedAmount`, dan `returnedQty` per baris.

**Ringkasan daftar:** retur bulan ini (terbit, bulan Jakarta), kredit pelanggan (jumlah dan nilai `creditRemaining` yang terbit), menunggu diterbitkan (jumlah dan nilai draf), dan `counts` per tab.

**Permission:** `MENU.SALES_RETURN = 'JP-SALES-RETURN'`, sub menu `JP-SALES`, `enabled` c/r/u/d: create = membuat retur; read = melihat; update = mengubah draf dan menerbitkan retur; delete = membatalkan retur.

**Frontend:** `/sales/returns` (KPI, tab Draf/Terbit/Selesai/Dibatalkan, tabel, menu aksi), `new` (dialog pilih faktur lalu form 3 langkah), `[id]`. Menu faktur mendapat "Buat Retur". Sidebar: "Retur Penjualan" diaktifkan.

## Keputusan saya (bukan dari user)

- Retur membalik jurnal ke akun pendapatan dan piutang faktur yang sama (tanpa akun "Retur Penjualan" terpisah).
- Akun kredit pelanggan memakai pemetaan `sales_overpayment` yang sudah ada; bila belum diatur, penerbitan yang menghasilkan kredit ditolak dengan pesan jelas.
- Tidak ada maker-checker; menerbitkan memakai hak update.
- Retur tidak mengubah baris atau subtotal faktur, hanya `finalAmount` dan sisa tagihan.

## Rencana (urutan kerja)

1. Konstanta, permission, nomor, sumber jurnal, field faktur.
2. `saleReturn.logic.js` murni (hitungan, penyelesaian, status, tab, ringkasan) test-first.
3. Model, validasi (test-first), service, controller, rute, registrasi.
4. Jurnal terbit dan pengaruh ke faktur (service), batalkan, penjagaan void faktur.
5. Frontend: API client, daftar, pilih faktur, form, detail, aksi faktur, sidebar.
6. Verifikasi dan review independen.
