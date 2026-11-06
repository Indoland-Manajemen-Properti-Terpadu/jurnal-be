# Laporan Neraca (Balance Sheet): Komposisi & Cara Perhitungan

Kode: `src/modules/balanceSheet/` (service: `balanceSheet.service.js`).

## 1. Endpoint

| Item | Nilai |
| --- | --- |
| Route | `GET /balance-sheet` (v1) |
| Parameter | `endDate` (alias `date`), tanggal cutoff |
| Site | diambil dari `req.site.id` |
| Hak akses | `auth()` + `menuAccess(MENU.GENLEDGER_BB, READ)` |

Neraca adalah **posisi per tanggal** (bukan rentang). Semua jurnal dari awal data sampai akhir hari `endDate` (23:59:59.999) dihitung.

## 2. Sumber data

Hanya satu koleksi: `JournalTransactionDetail` (baris debit/kredit jurnal).

Filter baris: `site` sama, `deleted: false`, `transactionDate <= endDate`.

Catatan:
- Jurnal **void** tetap ikut dihitung. Void membuat jurnal pembalik (debit/kredit ditukar) dengan tanggal yang sama, sehingga netonya nol.
- Jurnal saldo awal (`OPENING_BALANCE`) dan jurnal penutup (`CLOSING`) ikut dihitung seperti jurnal biasa.
- Akun yang `deleted: true` diabaikan. Akun yang punya riwayat jurnal tidak bisa dihapus, jadi ini aman.

## 3. Langkah perhitungan

1. **Kelompokkan per akun**: `totalDebit = Σ debit`, `totalCredit = Σ credit`.
2. **Gabungkan dengan akun dan kategori akun** (`accounts`, `categoryaccounts`). Kategori dinormalisasi: `trim` + huruf besar.
3. **Tentukan section** dari `categoryID` (tabel 4).
4. **Hitung saldo** sesuai section (tabel 5).
5. **Kelompokkan tampilan**: aset lancar, aset tidak lancar, depresiasi/amortisasi, kewajiban, ekuitas.
6. **Pendapatan dan beban tidak ditampilkan per akun.** Keduanya dijumlah menjadi laba bersih, lalu ditambahkan ke ekuitas sebagai satu baris "Laba Tahun Berjalan".

## 4. Pemetaan kategori ke section

| Section | `categoryID` | Keterangan |
| --- | --- | --- |
| Aset lancar | `KB`, `AP`, `PSD`, `ALL` | Kas & Bank, Akun Piutang, Persediaan, Aktiva Lancar Lainnya |
| Aset tidak lancar | `AT` | Aktiva Tetap |
| Depresiasi & Amortisasi | `DA`, `ALN` | lihat catatan 8.1 |
| Kewajiban | `AH`, `KLL`, `KJP` | Akun Hutang, Kewajiban Lancar Lainnya, Kewajiban Jangka Panjang |
| Ekuitas | `EKU` | Ekuitas |
| Pendapatan | `PEN`, `PLN` | hanya untuk laba bersih |
| Beban | `HPP`, `BEB`, `BLN` | hanya untuk laba bersih |

Kategori yang tidak dikenali: jika `isDebit = true` masuk aset (ke aset lancar), selain itu masuk kewajiban.

## 5. Rumus saldo per akun

| Section | Saldo |
| --- | --- |
| Aset | `totalDebit - totalCredit` |
| Kewajiban, Ekuitas, Pendapatan | `totalCredit - totalDebit` |
| Beban | `totalDebit - totalCredit` |

Akun kontra, misalnya akumulasi penyusutan (kategori `DA`, normal kredit), otomatis bernilai **negatif** pada aset sehingga mengurangi total aset.

## 6. Total dan persamaan akuntansi

```
netProfit            = Σ saldo pendapatan − Σ saldo beban
Ekuitas              = Σ akun ekuitas + netProfit   (baris "Laba Tahun Berjalan", tanpa accountId)

totalCurrentAssets   = Σ aset lancar
totalNonCurrentAssets= Σ aset tidak lancar
totalDepreciationAmortization = Σ blok depresiasi/amortisasi
totalAssets          = ketiganya dijumlah
totalLiabilities     = Σ kewajiban
totalEquity          = Σ ekuitas + netProfit
```

Persamaan **`totalAssets = totalLiabilities + totalEquity`** selalu terpenuhi selama setiap jurnal seimbang, karena tiap akun masuk tepat satu sisi dengan tanda saldo normalnya. Selisih saldo awal dibukukan ke akun ekuitas saldo awal, sehingga tidak merusak persamaan ini.

### Interaksi dengan tutup periode

- **Sebelum periode ditutup**: pendapatan dan beban masih berisi saldo, sehingga muncul di "Laba Tahun Berjalan".
- **Sesudah ditutup**: jurnal penutup (`CLOSING`, bertanggal akhir periode) menolkan akun pendapatan dan beban dan memindahkan labanya ke akun laba ditahan (`retained_earnings`, kategori `EKU`). Labanya kini muncul sebagai akun ekuitas biasa, sehingga tidak terhitung dua kali.
- Neraca dengan `endDate` **sebelum** tanggal penutupan tidak melihat jurnal penutup, jadi tampilannya tetap seperti sebelum ditutup.

## 7. Bentuk respons

```json
{
  "endDate": "2026-12-31",
  "assets": {
    "currentAssets": [{ "accountId", "accountNumber", "accountName", "categoryId", "categoryName", "balance" }],
    "nonCurrentAssets": [],
    "depreciationAmortization": [],
    "totalCurrentAssets": 0,
    "totalNonCurrentAssets": 0,
    "totalDepreciationAmortization": 0
  },
  "liabilities": [],
  "equity": [],
  "totalAssets": 0,
  "totalLiabilities": 0,
  "totalEquity": 0
}
```

## 8. Catatan dan keterbatasan saat ini

1. **`ALN` (Aktiva Lainnya) masuk blok Depresiasi & Amortisasi.** `ALN` bersaldo normal debit dan bukan depresiasi, jadi hanya tampilan dan subtotal blok yang keliru. Total aset tidak terpengaruh.
2. **"Laba Tahun Berjalan" bersifat kumulatif** dari awal data sampai `endDate` untuk periode yang belum ditutup, bukan per tahun buku. Jika beberapa tahun belum ditutup, labanya tergabung.
3. **Tidak ada pembulatan** (`round2`) pada penjumlahan, dan respons tidak membawa penanda seimbang atau selisih. Selisih float sangat kecil dapat muncul.
4. **Belum ada tes otomatis** untuk modul ini.
