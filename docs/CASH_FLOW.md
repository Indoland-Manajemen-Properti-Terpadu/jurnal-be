# Laporan Arus Kas — PRO-156 (backend/API)

Acuan implementasi meliputi [PRO-156](https://proapps1.atlassian.net/browse/PRO-156), PDF `panduan-arus-kas-proapps.pdf`, [panduan kedua metode](https://chatgpt.com/space/page_c7c87be7a3dc8191a54e0cb74e0e667f), [prototipe laporan](https://jurnalproapps.vercel.app/#laporan/arus-kas) dan [pemetaan akun](https://jurnalproapps.vercel.app/#pemetaan-arus-kas). Perubahan hanya di backend.

## Endpoint dan filter

Seluruh endpoint memerlukan autentikasi dan memakai site aktif pengguna. Hak baca `JP-GL-CF` berlaku untuk laporan, rincian, cetak, dan ekspor. Parameter laporan juga berlaku untuk `/print`, `/export/pdf`, `/export/xlsx` dan `/export/csv` di bawah `/v1/reports/cash-flow`.

```http
GET /v1/reports/cash-flow?period=this_month&comparison=previous_period
GET /v1/reports/cash-flow?period=this_quarter&comparison=previous_year&method=indirect
GET /v1/reports/cash-flow?startDate=2026-11-01&endDate=2026-11-04&comparison=custom&compareStartDate=2026-08-10&compareEndDate=2026-08-13
GET /v1/reports/cash-flow?comparison=monthly&startMonth=2026-06&endMonth=2026-11
GET /v1/reports/cash-flow/export/xlsx?comparison=yearly&startYear=2024&endYear=2026&detail=detailed&includeNonCash=true
```

| Parameter | Pilihan dan perilaku |
| --- | --- |
| `period` | `this_month` (default), `last_month`, `this_quarter`, `this_year`, `last_year`, `custom`. Periode berjalan sampai hari ini. Bulan dan tahun lalu memakai periode penuh. |
| `startDate`, `endDate` | Rentang inklusif `YYYY-MM-DD`. Wajib berpasangan untuk `custom`. Tanpa `period`, pasangan tanggal memilih `custom`. Maksimum satu tahun kecuali per tahun. |
| `method` | `direct` (langsung, default) atau `indirect` (tidak langsung). |
| `detail` | `summary` (Rekap per kelompok, default) atau `detailed` (Rinci dengan kode dan nama akun). |
| `showZero` | Default `false` menyembunyikan pos yang nol di semua kolom. |
| `includeTransactions` | Default `false`. Aktifkan untuk menyertakan jejak jurnal dalam respons dan lampiran ekspor, terpisah dari pilihan Rekap/Rinci. |
| `includeAccounts`, `includeReconciliation`, `includeNonCash` | Pilihan lampiran ekspor dan cetak. Default masing-masing `true`, `true`, `false`. JSON laporan tetap menyediakan ketiga bagian. |

### Pilihan `comparison`

| Nilai | Aturan |
| --- | --- |
| `none` | Tanpa pembanding (default). |
| `previous_period` | Geser satu bulan, kuartal atau tahun mengikuti preset. Misalnya 1–4 November pada “Bulan ini” dibandingkan dengan 1–4 Oktober. Untuk tanggal bebas gunakan jumlah hari yang sama tepat sebelum tanggal awal. |
| `previous_year` | Rentang yang sama setahun lalu. Tanggal 29 Februari menyesuaikan ke 28 Februari bila perlu. |
| `custom` | Tanggal pembanding tersendiri melalui `compareStartDate` dan `compareEndDate`, maksimum satu tahun. |
| `monthly` | Per bulan dengan `startMonth` dan `endMonth` berformat `YYYY-MM`, maksimum 12 bulan kalender. Default enam bulan termasuk bulan berjalan. |
| `yearly` | Per tahun dengan `startYear` dan `endYear` berformat `YYYY`, maksimum lima tahun kalender. Default tiga tahun termasuk tahun berjalan. |

Pemilih bulan atau tahun menggantikan filter periode utama. Jika pilihan berakhir pada bulan atau tahun berjalan, tanggal akhir mengikuti hari ini. Untuk memotong kolom awal atau akhir secara eksplisit, kirim pasangan tanggal harian sebagai pengganti pasangan bulan/tahun. Misalnya `comparison=monthly&startDate=2026-06-01&endDate=2026-11-04` menghasilkan Jun sampai Nov 2026 seperti pada contoh prototipe.

## Membaca respons

- Gunakan `data.columns` dan `data.rows` secara langsung. Urutan `row.values` mengikuti kolom. Setiap baris memiliki `key`, `kind`, dan `name`. Baris akun juga memiliki `parent`, `accountId`, dan `code`. Jumlah kelompok sudah mencakup baris akun.
- Dua periode memiliki kolom `current`, `compare`, `change`, `changePercent`. Perubahan adalah nilai utama dikurangi pembanding. Persentase berupa angka bulat terhadap nilai absolut pembanding atau `null` jika basis nol. `data.compare` memuat laporan pembanding dengan saldo awal dan Buku Besar tersendiri.
- `data.months` atau `data.years` memuat setiap periode termasuk yang kosong. Kolom terakhir `total` memakai laporan seluruh rentang. Saldo awal dan akhir berasal dari batas rentang. Saldo Buku Besar dibawa ke kolom berikutnya. Pos yang saling meniadakan antarperiode tetap terlihat.
- `summary` memuat `opening`, `openingAsOf`, `cashIn`, `cashOut` (positif), `cashJournalCount`, `closing`, dan `change`. Satu jurnal campuran dihitung sekali. Transfer internal tidak menambah nilai penerimaan atau pembayaran.
- `operating`, `investing`, `financing` memuat `lines` per pos, `groups` untuk pengelompokan pos langsung, serta `total`. Pembayaran bertanda negatif. Metode tidak langsung memakai `profitBeforeTax`, subtotal `beforeWorkingCapital` dan `generated`. `netProfit` tersedia sebagai informasi.
- `cashAccounts` dan `cashAccountTotals` memuat saldo awal, debit masuk, kredit keluar bertanda negatif, serta saldo akhir termasuk transfer internal. Saldo awal mencakup jurnal saldo awal dalam rentang. `nonCashTransactions` memuat transaksi investasi dan pendanaan tanpa mutasi kas, satu entri per jurnal.
- `reconciliation` menjembatani saldo Neraca ke Buku Besar sesuai cakupan kas. Bagian ini memuat penyesuaian Midtrans, Ayat Silang dan akun lainnya, saldo akhir serta selisih masing-masing metode, selisih arus operasi, nilai perlu ditinjau dan status `matched`. `warnings` menandai masalah seperti jurnal tidak seimbang atau akun tidak ditemukan.
- `precision` dan `negativeFormat` berasal dari satu pembacaan pengaturan site. Total dan perubahan dihitung dari nilai mentah sebelum pembulatan.

### Rincian satu sel

```http
GET /v1/reports/cash-flow/transactions?lineKey=customerReceipts&startDate=2026-11-01&endDate=2026-11-04
GET /v1/reports/cash-flow/transactions/export/csv?lineKey=customerReceipts&accountId=507f1f77bcf86cd799439012&startDate=2026-11-01&endDate=2026-11-04
```

Kirim `lineKey` dari pos atau kelompok, `method` yang sama, dan tanggal kolom yang diklik. Baris akun menggunakan `parent` sebagai `lineKey` ditambah `accountId`. Untuk Total gunakan rentang penuh dengan `comparison=monthly` atau `yearly`. Respons memuat `journalCount`, `total` dan `transactions` dengan ID, nomor, tanggal, dokumen sumber, pihak, rekening kas, akun lawan, deskripsi dan nominal alokasi. Satu jurnal dapat berkontribusi ke beberapa pos. Gunakan hak akses halaman sumber saat membuka dokumen.

## Pemetaan per site

```http
GET /v1/reports/cash-flow/mappings
PUT /v1/reports/cash-flow/mappings
```

Hak terpisah `JP-SETT-CF`: `read` untuk melihat, `update` untuk mengubah. Katalog permission menjelaskan dampaknya. Default Super Admin dan Admin mewarisi hak Settings; Accountant mendapat hak ini secara eksplisit. Jalankan migrasi menu/role melalui proses deployment proyek agar permission baru tersedia. Tidak ada skrip yang perlu mengubah jurnal lama.

GET menghasilkan `entries` (override tersimpan), `groups` (kelompok Rekap), `lines` (katalog pos), `accounts` (akun postable beserta pemetaan efektif), dan `overrideAccountIds` (akun yang memiliki override tersimpan). Pembacaan tidak membuat konfigurasi baru.

PUT mengganti **seluruh daftar override**, bukan seluruh COA. Kirim hanya akun yang dikonfigurasi khusus dan pertahankan override lain yang masih dipakai. Mengirim `entries: []` mengembalikan default.

```json
{
  "entries": [
    {
      "account": "507f1f77bcf86cd799439012",
      "role": "clearing",
      "inflow": "customerReceipts",
      "outflow": "otherPayments",
      "indirect": "auto"
    }
  ]
}
```

- `role`: `cash` (kas/setara kas), `transit` (kas dalam perjalanan), `clearing` (belum diakui kas), `regular` (akun lawan).
- `inflow` dan `outflow`: key pos katalog yang arah penerimaan/pembayarannya sesuai. Kedua arah dapat diatur terpisah. Field yang dihilangkan, kosong, atau null mengikuti pemetaan otomatis. Pemetaan manual suatu arah didahulukan dari alokasi item dokumen untuk akun tersebut.
- `indirect`: `auto`, `depreciation`, `amortization`, `incomeTaxExpense`, `incomeTaxPayable`, `nonCash`, atau `exchange` (revaluasi kas, bukan laba/rugi kurs realisasi pada pelunasan).

Akun harus unik, aktif, milik site ini, dan bukan head, termasuk ketika guard posting opsional belum dinyalakan. Referensi tersimpan terdaftar pada `ACCOUNT_REFERENCES`; akun yang dipakai konfigurasi tidak dapat dijadikan head. Default mempertimbangkan kategori, nomor dan nama akun karena beberapa nomor COA bawaan berbeda dari panduan, termasuk vendor, sewa, deposit dan beban akrual. Sesuaikan jika site menggunakan COA berbeda.

## Sumber angka dan kebijakan

- Hanya jurnal yang sudah dibukukan; dokumen PR/PV/faktur tidak ditambahkan lagi ke total. Dokumen draft belum memiliki arus kas.
- Kas masuk dan keluar diproses dari kaki debit/kredit masing-masing, sehingga jurnal penerimaan Rp5 juta sekaligus pembayaran Rp3 juta tetap menampilkan keduanya dengan net Rp2 juta.
- Tujuan pembayaran ditelusuri dari PV ke item faktur/PO/SPK, termasuk DP dan retensi. Pembayaran sebagian dibagi menurut proporsi item sumber dan dibatasi nilai kas aktual. Pelunasan penjualan memakai alokasi item pembayaran bila tersedia, atau proporsi faktur untuk data lama. Dokumen tidak dipakai sebagai sumber nominal kas tambahan.
- Jika tidak ada rincian sumber yang bisa ditelusuri, klasifikasi memakai akun lawan yang dibukukan dan pemetaannya; jurnal manual pelunasan AP tanpa referensi faktur tidak bisa menebak tujuan aset. Konfigurasikan akun hutang khusus bila diperlukan. Alokasi `proportional` ditandai dalam rincian.
- Midtrans `1-10005` default `clearing`: pembayaran tenant belum dihitung kas, settlement masuk bank baru dihitung. Biaya admin yang dipetakan `bankFees` dipisahkan dari penerimaan bersih. Jika provider diubah menjadi `cash`, settlement ke bank menjadi transfer internal dan hanya biaya yang mengurangi kas.
- Ayat Silang `1-10099` default `transit`. Saldo transit dikeluarkan dari kas tersedia sesuai rekonsiliasi prototipe. Mutasi transfer yang belum berpasangan dilaporkan terpisah di `transitChange` dalam `netChange`, di luar tiga aktivitas. Kedua sisi transfer saling menghapus jika terjadi dalam periode yang sama. Site yang mengakui transit sebagai kas dapat memilih `role=cash`.
- Pokok pinjaman dan modal masuk pendanaan; bunga default operasi. Pemetaan penerimaan jasa giro dapat diubah ke investasi; metode tidak langsung menyesuaikan agar tidak terhitung dua kali.
- Metode tidak langsung dimulai dari laba sebelum pajak, mengembalikan penyusutan/amortisasi sekali, mengeluarkan laba/rugi pelepasan, memisahkan pajak dibayar, serta menyesuaikan modal kerja untuk bagian investasi/pendanaan/nonkas. Transaksi aset secara kredit dan saldo awal tidak menjadi kas operasi palsu.
- Pasangan void/pembalik pada tanggal yang sama dikeluarkan dari tampilan. Jika tanggal pembalik berbeda periode, pergerakan jurnal asli dan koreksinya mengikuti tanggal masing-masing agar tetap cocok dengan Buku Besar; pembalik mewarisi klasifikasi sumber.
- `opening + netChange + exchangeEffect = closing`; `difference = ledgerClosing - closing`. Jurnal tidak seimbang tetap menghasilkan selisih yang terlihat.

PDF, cetak, XLSX dan CSV memakai baris yang sama dengan JSON. XLSX memisahkan lampiran ke sheet tersendiri. PDF memakai A3 untuk lebih dari enam bulan.

## Verifikasi

Jalankan `npm run check:permissions` dan `./node_modules/.bin/jest --runInBand --runTestsByPath tests/unit/cashFlow/*.test.js`. Pengujian memakai data terisolasi, termasuk skenario 1–4 November dengan kas awal Rp411.952.700 dan saldo akhir Rp416.962.700. Nilai contoh tidak digunakan dalam kode laporan.
