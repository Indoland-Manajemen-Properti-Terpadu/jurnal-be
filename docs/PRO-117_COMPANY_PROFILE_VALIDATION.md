# PRO-117 — Validasi identitas profil perusahaan

`PUT /v1/settings/company-profile` memvalidasi field yang dikirim sebelum controller/service menyimpan profil. Akses tetap memakai menu `JP-SETT-COMPANY` hak update.

| Field | Nilai yang diterima jika diisi | Pesan kesalahan format (HTTP 400) |
| --- | --- | --- |
| `npwp` | String berisi 15 atau 16 digit ASCII, atau format lama `00.000.000.0-000.000` | NPWP harus berisi 15 atau 16 digit angka, atau memakai format 00.000.000.0-000.000. |
| `postalCode` | String tepat 5 digit ASCII, misalnya `00123` | Kode pos harus berisi tepat 5 digit angka. |

Keduanya opsional: field yang tidak dikirim mempertahankan nilai tersimpan; string kosong `""` mengosongkan field. Spasi di awal/akhir dipangkas seperti sebelumnya. Angka JSON dan `null` ditolak. Nol di depan dan tanda baca format NPWP lama dipertahankan; backend tidak menambahkan nol, menghapus tanda baca, atau mengonversi NPWP 15 digit menjadi 16 digit. Ini adalah validasi bentuk input, tanpa pemeriksaan registrasi NPWP atau kecocokan kode pos dengan wilayah.

Kompatibilitas NPWP lama dipertahankan karena dokumen perusahaan pada fixture proyek menggunakan format `00.000.000.0-000.000`, dan profil awal dapat mengambil `companyNpwp` dari pengaturan lama. Rujukan format: [DJP — NPWP 16 digit dan asal format 15 digit](https://pajak.go.id/id/kenali-coretax/daftar/npwp) serta [contoh format lama pada lampiran PER-44/PJ/2008](https://jdih.kemenkeu.go.id/api/download/fulltext/2008/44~PJ~2008PerLamp.pdf#page=17).

Tidak ada migrasi atau perubahan nilai historis. Membaca profil lama dan memperbarui field lain tanpa mengirim `npwp`/`postalCode` tidak memvalidasi ulang nilai lama. Jika nilai lama yang salah ikut dikirim kembali dalam PUT, nilai itu ditolak dan perlu diperbaiki atau dikosongkan secara eksplisit.

Frontend perlu menyelaraskan petunjuk NPWP menjadi “15/16 digit angka atau format lama 00.000.000.0-000.000”, kode pos menjadi “5 digit angka”, dan mempertahankan input sebagai string. Error middleware mengembalikan rincian `data[]` dengan `field: "npwp"` atau `field: "postalCode"` dan `message` di atas agar pesan dapat ditampilkan pada field terkait.

Regresi dijalankan tanpa koneksi database:

```sh
npm test -- --runTestsByPath tests/unit/companyProfile/companyProfile.validation.test.js tests/unit/companyProfile/companyProfile.test.js tests/unit/companyProfile/companyProfile.logo.test.js
npm run check:permissions
```
