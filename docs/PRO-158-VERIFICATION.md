# PRO-158 — Hasil verifikasi backend

Pembaruan 15 Desember 2026: lihat [perbaikan review Raga dan verifikasi terbaru](PRO-158-RAGA-RETEST.md). Bukti 11 Desember di bawah ini adalah hasil implementasi awal.

11 Desember 2026. Implementasi laporan per tanggal, rekonsiliasi, ekspor, permission, sinkronisasi Postman dan handoff dua FE. Data uji seluruhnya sintetis/mocked; tidak menjalankan integration test pada DB dev atau mengklaim hasil saldo produksi.

## Cek terarah

- 99 test dalam 9 suite lolos: perhitungan, service dengan storage mock, HTTP route dengan auth fixture + middleware RBAC asli, export PDF/Excel/CSV, regresi ringkasan penjualan/pembelian, dan 22 cek akhir bulan AR/AP.
- `npm run check:permissions`: lolos, 497 route. Dijalankan memakai konfigurasi dummy lokal, tidak membuat koneksi DB.
- ESLint seluruh file JS yang diubah/ditambahkan: lolos.
- `git diff --check`: lolos.
- PDF kedua laporan: masing-masing 3 halaman landscape, 30 invoice sintetis, precision 4; ringkasan, lampiran, subtotal, saldo negatif merah, kop dan footer. Semua halaman diperiksa visual. Excel dua sheet dibaca kembali dan money cells bertipe number. CSV diperiksa formula injection dan angka negatif.
- Postman MCP: 14 request tersimpan beserta assertion; dua contoh sintetis. Folder dan contoh dibaca kembali. Tidak ada collection replacement, endpoint aplikasi produksi tidak dipanggil. Contoh akun AP di SaaS memakai kode DEMO, bukan mapping internal.

Perintah cek terarah:

```sh
npx jest --runInBand tests/unit/agingReport tests/unit/modules/saleOverview.test.js tests/unit/purchase/purchaseDashboard.logic.test.js tests/unit/purchase/purchaseDashboard.chain.test.js tests/unit/sale/sale.receivables.calc.test.js
npm run check:permissions
```

## Cek unit dan lint seluruh repo

Seluruh `tests/unit` dijalankan: **204 suite lolos, 7 suite gagal; 1.895 test lolos, 8 gagal** pada putaran penuh sebelum tambahan satu kasus retur AP terakhir. Kasus tambahan dan semua suite terkait kemudian diverifikasi lagi dalam 99 test terarah di atas.

Tujuh suite yang gagal juga direproduksi pada snapshot branch utama sebelum perubahan PRO-158 (`70f1835`):

| Suite baseline | Kegagalan |
| --- | --- |
| `tests/unit/utils/reportPrecision.test.js` | Asumsi output Excel sinkron pada export lama |
| `tests/unit/trialBalance/trialBalance.calc.test.js` | Ekspektasi CSV dua desimal literal dan struktur Excel lama |
| `tests/unit/balanceSheet/balanceSheet.export.test.js` | Ekspektasi header CSV lama |
| `tests/unit/models/plugins/toJSON.plugin.test.js` | Private field saat custom transform |
| `tests/unit/profitLoss/profitLoss.statement.test.js` | Ekspektasi export lama |
| `tests/unit/stock/stockOpname.pdf.test.js` | Ekspektasi teks status lama |
| `tests/unit/models/plugins/paginate.plugin.test.js` | Import `../../utils/setupTestDB` tidak ditemukan |

`npm run lint` penuh: 47 error dan 38 warning pada file di luar perubahan ini (termasuk skrip lama, `coa.migration.js`, bank reconciliation, dan test lama). Tidak ada error lint pada file PRO-158. Kegagalan baseline tidak dibetulkan dengan mengubah cakupan pekerjaan ini. Beberapa test baseline juga memunculkan warning migration buffering; konfigurasi test diarahkan ke URL dummy localhost, bukan DB dev.

## Rekonsiliasi akhir bulan — fixture sintetis

Fixture terpisah memuat invoice Januari, pembayaran Maret, retur Mei, kredit Juli, dan invoice kedua Oktober. Saldo ekspektasi dihitung dari kejadian yang sudah diketahui, dibandingkan ke saldo invoice hasil rekonstruksi serta baris jurnal. Angka berikut **bukan saldo site produksi**.

| Per tanggal | AR fixture | AP fixture | Selisih keduanya |
| --- | ---: | ---: | ---: |
| 2026-01-31 | 1.000 | 1.000 | 0 |
| 2026-02-28 | 1.000 | 1.000 | 0 |
| 2026-03-31 | 800 | 800 | 0 |
| 2026-04-30 | 800 | 800 | 0 |
| 2026-05-31 | 700 | 700 | 0 |
| 2026-06-30 | 700 | 700 | 0 |
| 2026-07-31 | 650 | 650 | 0 |
| 2026-08-31 | 650 | 650 | 0 |
| 2026-09-30 | 650 | 650 | 0 |
| 2026-10-31 | 1.150 | 1.150 | 0 |
| 2026-11-30 | 1.150 | 1.150 | 0 |

Pengujian saldo deployment/produksi Jan–Nov tetap perlu dilakukan saat UAT oleh pemilik site dan tim FE. Nilai contoh prototipe per 4 November tidak dipakai sebagai assertion terhadap database yang belum diakses.

## Temuan dan perbaikan

- Merah — saldo kini dipakai untuk tanggal lampau: laporan baru merekonstruksi invoice dan settlement bertanggal dari jurnal; PV draft dan pembayaran setelah cut-off tidak mengurangi saldo.
- Merah — kredit retur AP di faktur lunas berpotensi hilang bila sisa dipaksa nol: saldo negatif dipertahankan, refund dan transfer kredit ditelusuri tanpa pengurangan ganda.
- Merah — representasi BSON ObjectId memiliki properti id berupa Buffer: helper memakai `toHexString`, dijaga regression test.
- Kuning — alokasi kredit AP yang dibatalkan tidak menyimpan tanggal: write baru menyimpan `voidedAt`; legacy tanpa marker diberi warning, tidak dimigrasi diam-diam.
- Kuning — akun prototipe berbeda dari seed: default BE accounts_payable `2-20200`; laporan juga mendeteksi mapping site, akun faktur/biaya/kontak, serta `2-10200` dan keluarga `2-10000`. Akun aktual produksi belum dikonfirmasi. Retensi `2-10160` dan barang diterima belum ditagih `2-10150` di luar umur.
- Kuning — void BE membalik ke tanggal jurnal asal: laporan mengikuti tanggal pembukuan pembalik; timestamp klik void bukan cut-off akuntansi.
- Minor — footer PDF bertumpuk dengan tabel pada render awal: margin halaman diperbaiki dan render final diperiksa ulang.

## File pekerjaan

| File | Perubahan |
| --- | --- |
| `src/modules/agingReport/agingReport.calc.js` | Perhitungan historis, umur, grup dan total murni |
| `src/modules/agingReport/agingReport.service.js` | Read-only site scoped, pemilihan akun, timeline dan rekonsiliasi |
| `src/modules/agingReport/agingReport.validations.js` | Validasi tanggal, kelompok dan filter |
| `src/modules/agingReport/agingReport.controller.js` | Envelope API serta file download/print |
| `src/modules/agingReport/agingReport.routes.js` | Sepuluh route dengan auth dan permission read |
| `src/modules/agingReport/agingReport.export.js` | PDF landscape, Excel dua sheet dan CSV |
| `src/modules/agingReport/index.js` | Ekspor modul |
| `src/routes/v1/index.js` | Registrasi laporan |
| `src/constant/roles.js` | Dua permission baru |
| `src/models/migrations/menu.migration.js` | Katalog, description dan actions |
| `src/models/migrations/menuAccessRolePermission.migration.js` | Hak role default |
| `src/modules/purchaseBill/purchaseBill.model.js` | Timestamp void alokasi kredit |
| `src/modules/purchaseBill/purchaseBill.credit.js` | Simpan timestamp void |
| `src/modules/sale/sale.receivables.js` | Kartu umur memakai mesin laporan bersama |
| `src/modules/sale/saleOverview.service.js` | Ringkasan penjualan memakai umur bersama |
| `src/modules/purchaseDashboard/purchaseDashboard.service.js` | Ringkasan pembelian memakai umur bersama |
| `tests/fixtures/agingReport.fixture.js` | Sampel export sintetis |
| `tests/fixtures/agingReport.timeline.js` | Kejadian bulanan sintetis |
| `tests/unit/agingReport/agingReport.calc.test.js` | Timeline, batas tanggal/umur, negatif, retur/refund/transfer |
| `tests/unit/agingReport/agingReport.service.test.js` | Isolasi site, mapping, filter vs rekonsiliasi |
| `tests/unit/agingReport/agingReport.routes.test.js` | HTTP envelope, validasi, auth dan RBAC |
| `tests/unit/agingReport/agingReport.export.test.js` | Presisi, angka Excel dan keamanan CSV |
| `tests/unit/agingReport/agingReport.monthEnd.test.js` | Jan–Nov untuk AR dan AP |
| `postman/pro158-aging.postman_collection.json` | Salinan request dan assertion |
| `postman/pro158-mcp-sync.json` | ID serta hasil sinkronisasi MCP |
| `docs/PRO-158-AGING-API.md` | Kontrak API |
| `docs/HANDOFF_FE_PRO-158.md` | Handoff FE lokal dan FE Rizky |
| `docs/PRO-158-VERIFICATION.md` | Hasil dan batas verifikasi |
| `docs/examples/pro158/.gitattributes` | Menjaga PDF/Excel sebagai binary agar tidak rusak oleh normalisasi newline Git |
| `docs/examples/pro158/umur-piutang-2026-09-30.pdf` | Contoh PDF AR sintetis |
| `docs/examples/pro158/umur-hutang-2026-09-30.pdf` | Contoh PDF AP sintetis |
| `docs/examples/pro158/umur-piutang-2026-09-30.xlsx` | Contoh Excel AR sintetis |
| `docs/examples/pro158/umur-hutang-2026-09-30.xlsx` | Contoh Excel AP sintetis |
| `docs/examples/pro158/umur-piutang-2026-09-30.csv` | Contoh CSV AR sintetis |
| `docs/examples/pro158/umur-hutang-2026-09-30.csv` | Contoh CSV AP sintetis |
