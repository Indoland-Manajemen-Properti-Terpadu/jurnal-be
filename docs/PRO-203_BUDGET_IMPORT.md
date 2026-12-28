# PRO-203 — Impor isian anggaran

Impor memasukkan nilai ke editor, tanpa menyimpan draf, membuat jurnal, atau mengganti versi berlaku. Pengguna tetap menekan **Simpan draf** atau **Ajukan persetujuan**; alur persetujuan BUDGET yang telah dikonfigurasi tetap dipakai. Accounting Sandbox: `/budget-planning?year=2026`.

## Kontrak HTTP

Semua endpoint memakai bearer login/site aktif. `JP-BUDGET` hak **read** untuk GET dan **create** untuk POST impor. Pemilik draf atau Super Admin dapat mengimpor; draf menunggu persetujuan ditolak. Penyimpanan draf lama tetap memerlukan **update**. Hak persetujuan tetap `JP-BUDGET-APR` update dan `canDecide` dari API.

| Metode | Path `/v1/budgets` | Input | Hasil |
| --- | --- | --- | --- |
| GET | `/accounts` | — | Akun laba rugi aktif/postable, `normalBalance`, `isHead`, `isPostable`, `section`, `rarelyBudgeted`, `precision` |
| GET | `/:year/import/template` | — | XLSX terisi dari draf tersimpan, atau akun standar jika belum ada draf |
| POST | `/:year/import/template` | JSON `{ revision, lines: [{account, month, amount}] }` | XLSX persis dari isian editor yang belum disimpan |
| POST | `/:year/import` | multipart `file`, `revision` | `rows`, `columns`, jumlah valid/invalid, `canApply`, `canImport`, `previewToken`, `precision` |
| POST | `/:year/import/apply` | multipart file yang sama, `revision`, `previewToken` | `{ replaceAll: false, applied, lines, precision }`; hanya akun terisi, selalu 12 bulan per akun |

`revision: 0` berarti belum ada anggaran tahun tersebut; gunakan revisi terkini untuk draf/revisi. Tahun 2000–2100. Template, pratinjau, dan apply memeriksa status, pemilik, dan revisi. Token berlaku 30 menit dan terikat file, site, aktor, tahun, revisi, serta hasil pemetaan akun. Apply selalu memvalidasi ulang. Semua kegagalan mencegah pemakaian sebagian hasil. Upload dihapus setelah request, termasuk request tidak valid.

Kesalahan file menghasilkan pratinjau HTTP 200 dengan `canApply: false`, `previewToken: null`, dan pesan tiap baris/kolom. File tak terbaca/kosong, token tidak valid, status menunggu, atau apply yang tidak valid menghasilkan 400; pemilik berbeda 403; revisi usang 409. Frontend menampilkan pesan API, termasuk 403.

## Template dan aturan

Ketiga sheet template mengikuti prototipe `ProgrammerMuda/Web-Jurnal-Proapps` (PRO-203, `a1b4f42`): **Template Anggaran**, **Petunjuk Pengisian**, dan **Referensi Akun**. Nama/urutan tab, teks petunjuk/contoh, warna, font, lebar kolom, tinggi baris, merge, freeze, filter, dropdown, warna tab dan pengaturan cetak dibandingkan dengan XLSX yang dihasilkan langsung oleh kode prototipe. Fixture asli tersimpan di `tests/fixtures/budget/`, dengan uji kesamaan di `tests/unit/budget/budget.importTemplate.test.js`. Format nominal tetap mengikuti precision site; pada precision 2 seluruh properti yang dibandingkan sama dengan prototipe. Urut pendapatan, HPP, beban operasional, pendapatan lainnya, beban lainnya, pajak penghasilan. Retur/selisih dan akun jarang dianggarkan tersedia di referensi; tetap ditulis di template jika sudah ada dalam editor.

Kolom: **Akun**, Januari–Desember, **Setahun**. Akun menerima kode saja atau `kode · nama`. File `.xlsx` atau CSV UTF-8 (koma/titik koma), maksimum 5 MB dan 5.000 baris. Header sederhana di baris pertama juga diterima. Akun wajib; kolom bulan/Setahun boleh tidak disertakan jika tidak dipakai.

- Baris tanpa angka tidak mengubah editor, dan tidak ikut hitungan duplikat. Akun yang tidak ada di file juga tetap. Isi nol eksplisit untuk menolkan satu akun; hapus akun melalui editor.
- Jika ada bulan terisi, bulan kosong menjadi nol. Jika hanya Setahun terisi, dibagi rata; sisa masuk Desember. `120000001` menjadi `10000000` Januari–November dan `10000001` Desember.
- Angka impor dibulatkan ke rupiah sesuai tiket; tampilan/Excel/pratinjau tetap memakai `precision` site lewat helper uang bersama. Teks desimal menerima titik/koma maksimal dua digit agar `1.000` tidak dianggap ambigu. Sel numerik Excel dibaca sebagai nilai angka.
- Tolak negatif, Rp, pemisah ribuan, rumus termasuk di kolom tambahan, akun induk/arsip/non-laba-rugi/site lain, akun terisi ganda, dan Setahun yang berbeda dengan total bulan setelah pembulatan.
- Batas nominal setahun per akun `900719925474`, mengikuti penyimpanan integer skala 10.000 yang sudah dipakai Budget. Draft menerima sampai 60.000 baris bulanan; JSON anggaran memiliki limit khusus 10 MB. Endpoint lain memakai limit lama.
- Backend save tetap memvalidasi akun postable/site/kategori, negatif, desimal site, duplikat akun/bulan, dan overflow jumlah akun. Update memakai kondisi revisi **dan status** agar pengajuan bersamaan tidak tertimpa penyimpanan draf.

## Integrasi frontend tim

1. Ambil `/accounts`; jangan memakai akun induk atau neraca.
2. POST template dengan seluruh `lines` editor terbaru; jangan unduh hanya dari draf tersimpan saat ada perubahan lokal.
3. Preview file; aktifkan Masukkan hanya saat semua baris valid dan token tersedia.
4. Apply file/token yang sama, lalu **gabungkan hanya akun dari `data.lines`** ke editor. Jangan mengosongkan akun lain. Bandingkan dengan `approvedVersion.lines` untuk warna revisi, sama seperti input manual.
5. Save via POST `/v1/budgets` atau PUT `/:year`, lalu submit terpisah. Versi lama tetap dipakai sampai persetujuan akhir.
6. Sembunyikan impor tanpa hak create, tanpa hak edit dokumen, atau saat menunggu persetujuan. Persetujuan tetap mengikuti role yang disetel (Chief Finance kemudian Building Manager bila demikian konfigurasi site).

Postman All Features > Budget > PRO-203 · Impor Anggaran Tahunan berisi request lengkap, contoh multipart, dan assertions. Set `base_url` sesuai dev/staging/production, `accessToken`, `budget_year`, dan `budget_revision`; pilih ulang file lokal untuk preview/apply. Production disiapkan sebagai panduan integrasi Rizky, tanpa push ke branch production dalam pekerjaan ini.
