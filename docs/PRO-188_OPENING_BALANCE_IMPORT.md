# PRO-188 — Impor isian Saldo Awal

Mengikuti [PRO-188](https://proapps1.atlassian.net/browse/PRO-188) dan prototipe `7f236f1fc27592314a12f2ec3df86ed6fa1a515c`. Frontend pribadi: `/settings/initial-balance`. Frontend production: `/general-journal/beginning-balance`.

## Alur dan hak

Seluruh endpoint memakai `auth()` dan menu `JP-GL` (General Ledger). Endpoint baru tidak menyimpan draf, snapshot akun, jurnal, atau receipt impor.

| Method | Path `/v1/accounts/...` | Hak | Fungsi |
| --- | --- | --- | --- |
| GET | `opening-balance/import/template` | read | Template dari draf/snapshot saldo awal tersimpan, atau nol pada site baru |
| POST | `opening-balance/import/template` | create | Template dari isian editor saat ini, termasuk yang belum disimpan |
| POST | `opening-balance/import` | create | Pratinjau file, tanpa penyimpanan |
| POST | `opening-balance/import/apply` | create | Validasi ulang dan kembalikan pengganti seluruh isian editor, tanpa penyimpanan |

POST unduhan menerima JSON `{balances:[{account,debit,credit}]}`. `account` adalah ID, hanya akun postable dari site aktif; tidak mengirim tanggal konversi. Kirim seluruh isian yang sedang tampil, termasuk nilai nol dan akun Ekuitas Saldo Awal; akun yang tidak dikirim diisi nol pada template. Maksimum 5000 baris. Penggunaan POST diperlukan untuk snapshot editor yang bisa melampaui batas panjang URL; GET tetap tersedia bagi pembaca tanpa hak create.

Template memiliki sheet `Template Saldo Awal`, `Petunjuk Pengisian`, `Referensi Akun`. Header baris 5: **Nomor Akun, Debit, Kredit**; nilai mulai baris 6. Semua akun postable yang tidak diarsipkan telah diisi nomor · nama beserta nilai editor. Akun induk tidak ikut. Format uang memakai presisi site dan nilai aslinya dipertahankan, sementara validasi input mengikuti batas dua desimal pada tiket. Tanggal konversi hanya di halaman.

## Pratinjau dan Masukkan akun

Upload multipart field `file`: `.xlsx` atau CSV UTF-8 dengan pemisah koma/titik koma, maksimum 5 MB/5000 baris. CSV memakai tiga header yang sama di baris pertama. Nomor akun saja atau `nomor · nama` diterima. Format Teks menjaga nol di depan. Gunakan titik desimal, tanpa Rp/pemisah ribuan.

Respons pratinjau di dalam envelope `data`:

```json
{
  "kind": "OPENING_BALANCE",
  "precision": 3,
  "totalRows": 1,
  "validRows": 1,
  "invalidRows": 0,
  "canApply": true,
  "canImport": true,
  "columns": [{"key":"accountNumber","title":"Nomor Akun"},{"key":"debit","title":"Debit","type":"money"},{"key":"credit","title":"Kredit","type":"money"}],
  "rows": [{"rowNumber":6,"values":{"accountNumber":"1-10001 · Kas","debit":1000.25,"credit":0},"errors":[]}],
  "summary": {"totalDebit":1000.25,"totalCredit":0,"difference":1000.25},
  "previewToken": "..."
}
```

Baris akun valid tanpa saldo tidak ditampilkan dalam pratinjau, tetapi tetap diperiksa untuk duplikat dan tetap menjadi nol saat apply. Error selalu membawa `field` dan `message` serta nomor baris asli. Jika ada satu error, `canApply=false` dan token `null`; jangan mengubah satu pun isian halaman.

Yang ditolak: Debit dan Kredit positif bersamaan; akun ganda (termasuk baris nol); akun induk/arsip/tidak ditemukan/site lain; nomor akun kosong dengan nominal; nominal negatif, pemisah ribuan, lebih dari dua angka desimal, notasi eksponen pada teks, rumus Excel; file tanpa satu pun nominal nonnol. Batas nominal per akun mengikuti prototipe: 9.999.999.999.999. Tidak membulatkan input yang tidak valid.

Tombol **Masukkan N akun** memanggil `opening-balance/import/apply` dengan multipart `file` ASLI yang sama dan `previewToken`. Token berlaku 30 menit, terikat file/site/aktor serta seluruh payload replacement. Referensi divalidasi ulang; perubahan material daftar akun/hierarki memerlukan pratinjau kembali.

Respons apply HTTP 200:

```json
{"data":{"replaceAll":true,"applied":1,"balances":[{"account":"ACCOUNT_ID","debit":1000.25,"credit":0},{"account":"OTHER_ACCOUNT_ID","debit":0,"credit":0}],"precision":3,"summary":{"totalDebit":1000.25,"totalCredit":0,"difference":1000.25}}}
```

`balances` adalah payload input tervalidasi untuk editor, termasuk nol bagi SEMUA akun postable yang tidak diisi atau tidak ada di file. Pertahankan nilai mentahnya; `rows.values` dan `summary` memakai `precision` untuk tampilan. Frontend mengganti seluruh isian sekaligus, menandainya sebagai perubahan belum disimpan, dan mempertahankan tanggal konversi. Apply tidak mengubah tanggal, `isPublished`, snapshot tersimpan untuk Batal Perubahan, atau pembukuan. Tidak memanggil Save Draft/Publish dari handler apply.

Akun Ekuitas Saldo Awal dapat ikut dalam input dan template sesuai prototipe. Selisih baru digabung ke akun mapping `opening_balance_equity` (default `3-10000`) oleh publikasi yang sudah ada. Selisih tidak membuat pratinjau/apply gagal.

## Simpan dan publikasi

Setelah pengguna memeriksa angka/tanggal, gunakan endpoint yang sudah ada:

- Simpan draf: `POST /v1/accounts/set/draft-start-amount` dengan `{period,balances}`. Draf belum masuk pembukuan; aturan draf sesudah publikasi tetap berlaku.
- Publikasi: `POST /v1/accounts/set/save-start-amount` dengan `{period,balances}`. Satu transaksi membalik jurnal saldo awal lama, mengganti snapshot, menggabungkan selisih ke Ekuitas Saldo Awal, membuat satu jurnal pengganti dan menyimpan audit.

Tidak ada receipt yang melarang unggah ulang. File yang sama boleh di-preview/apply berulang karena hanya mengganti input; publikasi ulang memakai mekanisme replacement PRO-155 sehingga saldo tidak ditambahkan dua kali. Jangan memakai endpoint commit impor COA atau jurnal umum untuk fitur ini.

## Verifikasi

Unit test mencakup workbook unduh–unggah dengan presisi selain 2, snapshot editor/tersimpan, referensi/hierarki/site, semua validasi negatif, apply tanpa write, token, unggah ulang, serta publikasi ulang dengan selisih. Browser lokal memakai API fixture untuk unduh dari perubahan belum disimpan, replacement/nol, tanggal tetap, Batal Perubahan, file campuran invalid, publikasi ulang, site baru, permission dan regresi modal PRO-186. Tidak menjalankan integration test pada database dev.
