# Laporan Neraca (Balance Sheet): Komposisi & Cara Perhitungan

Kode: `src/modules/balanceSheet/` (service: `balanceSheet.service.js`).

## 1. Endpoint

| Item | Nilai |
| --- | --- |
| Route | `GET /v1/reports/balance-sheet` (export: `/export/pdf`, `/export/xlsx`, `/export/csv`, print: `/print`) |
| Tanggal posisi | `endDate` atau `date` (format `YYYY-MM-DD`); `as_of` diterima sebagai alias lama |
| Awal periode | `startDate` opsional, default tanggal 1 pada bulan `endDate`; dipakai di judul dan hitungan pembanding |
| Pembanding | `compare=none\|previous_period\|previous_year\|custom`; untuk `custom` wajib `compareStartDate` dan `compareEndDate` |
| Alias pembanding lama | `compare_as_of=YYYY-MM-DD` setara `compare=custom` dengan awal tanggal 1 pada bulan pembanding; jangan dikirim bersama `compare` |
| Opsi tampilan | `showZero` dan `summary` (boolean, default `false`) |
| Site | diambil dari `req.site.id` |
| Hak akses | `auth()` + `menuAccess(MENU.GENLEDGER_BB, READ)` |

Neraca adalah **posisi per tanggal** (bukan rentang). Semua jurnal dari awal data sampai akhir hari `endDate` (23:59:59.999) dihitung.
Contoh: `GET /v1/reports/balance-sheet?date=2026-11-04` menampilkan posisi per 4 November. UI boleh menampilkan `startDate`–`endDate`, tetapi saldo ditentukan oleh `endDate`. Perbandingan memakai saldo pada `comparison.endDate`.

## 2. Sumber data

Saldo akun dibaca dari `JournalTransactionDetail` (baris debit/kredit jurnal). Akun, kategori, pengaturan site, jumlah jurnal, dan laba/rugi dibaca untuk menyusun rincian serta ringkasan laporan.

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
6. **Pendapatan dan beban tidak ditampilkan per akun.** Labanya ditampilkan pada ekuitas sebagai "Laba Tahun Berjalan"; laba periode lalu yang belum ditutup ditampilkan pada baris terpisah.

## 4. Pemetaan kategori ke section

| Section | `categoryID` | Keterangan |
| --- | --- | --- |
| Aset lancar | `KB`, `AR`, `PSD`, `ALL` | Kas & Bank, Akun Piutang, Persediaan, Aktiva Lancar Lainnya |
| Aset tidak lancar | `AT`, `ALN` | Aktiva Tetap, Aktiva Lainnya |
| Depresiasi & Amortisasi | `DA` | saldo normal kredit mengurangi total aset |
| Kewajiban | `AP`, `KLL`, `KJP` | Akun Hutang, Kewajiban Lancar Lainnya, Kewajiban Jangka Panjang |
| Ekuitas | `EKU` | Ekuitas |
| Pendapatan | `PDP`, `PLN` | hanya untuk laba bersih |
| Beban | `HPP`, `BOP`, `BLN` | hanya untuk laba bersih |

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
currentYearProfit    = laba/rugi tahun berjalan sampai endDate
priorYearProfit      = netProfit − currentYearProfit (laba periode lalu yang belum ditutup)
Ekuitas              = Σ akun ekuitas + currentYearProfit + priorYearProfit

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

Contoh potongan respons sukses (rincian `assets`, `liabilities`, `equity`, dan `totals` tetap ada di dalam `data`):

```json
{
  "code": 200,
  "message": "Get balance sheet success",
  "data": {
    "startDate": "2026-12-01",
    "endDate": "2026-12-31",
    "precision": 2,
    "negativeFormat": "parentheses",
    "filters": { "showZero": false, "summary": false, "compare": "none" },
    "journalCount": 0,
    "comparison": null,
    "currentYearProfit": 0,
    "priorYearProfit": 0,
    "overdrafts": [],
    "unmapped": [],
    "totalAssets": 0,
    "totalLiabilities": 0,
    "totalEquity": 0,
    "totalLiabilitiesAndEquity": 0
  }
}
```

`overdrafts` berisi akun bank yang saldonya negatif pada tanggal posisi, direklasifikasi menjadi kewajiban Cerukan Bank. Setiap item berisi `accountNumber`, `accountName`, dan `balance` positif. Baris ekuitas "Laba Tahun Berjalan" memiliki `derived: true` agar FE dapat membuka rincian laba; baris laba periode lalu memiliki `derived: false`.
`unmapped` berisi akun bersaldo nonnol dengan kategori yang tidak dikenali. Akun tetap ikut laporan sesuai fallback `isDebit` yang berlaku saat ini, sementara FE menampilkan peringatan untuk memperbaiki kategorinya.

## 8. Catatan dan keterbatasan saat ini

1. Kategori yang tidak dikenali tetap dihitung pada aset lancar atau kewajiban jangka pendek menurut `isDebit`, dan dicantumkan di `unmapped` agar pengguna dapat memperbaiki kategori akun.
2. Laba yang belum ditutup dari tahun sebelumnya masuk `priorYearProfit`; laba tahun berjalan masuk `currentYearProfit`. Keduanya juga muncul sebagai baris ekuitas terpisah.
3. Nilai uang dalam respons dibulatkan sesuai `precision` site. Respons tidak membawa penanda seimbang atau selisih; klien dapat membandingkan `totalAssets` dengan `totalLiabilitiesAndEquity`.
