# PRO-190 — Impor pengaturan

Acuan: prototipe `ProgrammerMuda/Web-Jurnal-Proapps@c78abd4184008d7ae05a8a471e35a2756215cf46` dan Jira PRO-190.

Kontrak mengikuti PRO-186: setiap resource memiliki `GET {base}/import/template`, `POST {base}/import` (pratinjau tanpa write), dan `POST {base}/commit/import` (simpan seluruh file).

| Data | Base | Permission |
| --- | --- | --- |
| Syarat Pembayaran | `/v1/settings/payment-terms` | SETTING: read untuk template, create untuk impor |
| Metode Pembayaran | `/v1/payment-methods` | SETTING |
| Parameter Pajak | `/v1/taxes` | PRODUCT, sesuai route pajak yang sudah ada |
| Penomoran Dokumen | `/v1/settings/number-formats` | SETTING |

Semua request memerlukan autentikasi dan site aktif. Site dan aktor selalu diambil dari autentikasi, bukan body. Unggah `multipart/form-data` dengan field `file` (.xlsx atau CSV UTF-8, 5 MB, maksimal 5.000 baris data). Commit menambahkan `previewToken` dari pratinjau file yang sama. Token berlaku 30 menit, terikat file, jenis impor, site, aktor, dan hasil resolusi data. File divalidasi kembali saat commit.

Respons pratinjau: `{code:200,message,data:{kind,precision,totalRows,validRows,invalidRows,canImport,columns:[{key,title,type}],rows:[{rowNumber,values,errors:[{field,message}]}],previewToken}}`. Baris mengikuti nomor asli Excel/CSV. Token hanya diberikan bila semua baris valid. Commit berhasil: HTTP 201, `data:{imported,importedLines,failed:0}`. HTTP 400 untuk file/validasi/token tidak sesuai; 409 untuk file yang sudah pernah berhasil. Seluruh file disimpan dalam satu transaksi; tidak ada simpan sebagian.

Template mengikuti kolom, label, pilihan, lebar, warna, pengelompokan LANGKAH, dan petunjuk prototipe: judul baris 1, intro baris 2, grup baris 4, header baris 5, isian mulai baris 6. Sheet utama kosong, contoh hanya di Petunjuk Pengisian. Referensi akun diambil ulang dari site saat download, hanya akun aktif yang dapat diposting dan kategori yang diizinkan form. Nomor akun saja diterima. CSV memakai header yang sama di baris pertama; dropdown dan sheet petunjuk hanya ada di XLSX.

Frontend: dropdown Tambah satu/Impor; modal bersama unduh–unggah–pratinjau–simpan; tampilkan error per baris, filter baris bermasalah dan pagination; nonaktifkan Simpan bila invalid; reset pratinjau/token saat file berubah atau site berganti; muat ulang daftar setelah commit. Pengguna read-only boleh mengunduh template, tanpa unggah/commit.

Impor hanya menambah data. Nama unik per site dan file tanpa membedakan huruf besar/kecil. Rumus Excel, pilihan tak dikenal, nilai di luar batas dan akun dari site lain ditolak. Penomoran memakai prefix + nomor urut minimal 5 digit + suffix dan tidak mereset bulanan; satu jenis hanya satu format. Nomor awal kosong = 1; Aktif kosong = Ya.

## Penyesuaian terhadap backend yang disepakati

Aturan uang muka backend dipertahankan atas keputusan pengguna: uang muka ditagih terpisah dan termin dihitung dari sisa. Untuk Jasa (SPK) + Termin / milestone + Sebagian (uang muka %), kolom Uang Muka di Luar Termin wajib Ya; Tidak/kosong ditolak dengan alasan per baris. Template tetap menampilkan seluruh kolom/pilihan prototipe. Mekanisme barang yang belum didukung backend ditolak secara eksplisit, bukan diubah diam-diam.

Tindak lanjut 28 Desember: judul kolom menjadi `Uang Muka di Luar Termin (Ya/Tidak, khusus Jasa)` dan petunjuknya menyebut `Kosongkan untuk Barang (PO)`. Header lama `(Ya/Tidak)` tetap dibaca. Bila Pembayaran di Muka kosong tetapi Uang Muka (%) valid, pratinjau menganggapnya `Sebagian (uang muka %)`. Pilihan eksplisit `Tidak ada` bersama persen tetap salah. `Ya` di kolom Uang Muka di Luar Termin untuk Barang atau Barang & jasa ditolak. String biaya admin dan nomor awal dengan pola pemisah ribuan tunggal seperti `2.500`, `2,500`, dan `10.000` ditolak di CSV maupun sel Excel berformat teks.

Barang dengan uang muka/retensi dan beberapa termin masih ditolak dalam impor. Pengadaan juga menolaknya melalui `receiptPolicyErrors`, opsi termin barang menyembunyikannya, dan guard FPB memblokir PO lama yang memakai kombinasi itu. Barang bertahap saat ini memakai kuantitas fisik dan FPB untuk tagihan, sedangkan faktur DP barang yang didukung adalah alur sekali tagih. Mengizinkan impor saja akan menghasilkan syarat yang tidak bisa digunakan pada PO. Keputusan produk diperlukan untuk memilih bagaimana faktur DP, tagihan berdasarkan FPB, pembagian termin, dan retensi dipadukan sebelum kontrak tersebut dibuka di seluruh alur.

Jumlah Termin Barang disimpan sebagai `defaultGoodsInstallments`; Jumlah Termin Jasa sebagai `defaultInstallments`. Nilai barang dipakai pada snapshot penawaran barang, tanpa memecah kuantitas fisik PO menjadi baris jasa. Jumlah Periode mendukung 1–60 sesuai tiket. Tarif pajak tanpa kolom Jenis Pajak mengikuti helper backend `taxTypeForExpense`: nama yang memuat PPh menjadi `other`, selain itu `ppn`; dampak tetap berasal dari pilihan Menambah/Memotong tagihan. Nomor awal menjadi nilai penghitung pertama, bukan selalu 1.

## Verifikasi

- 171 tes terkait impor, aturan termin/jadwal, metode pembayaran, pajak, dan katalog penomoran lulus. Termasuk round-trip XLSX, CSV, 5.000 baris, conditional fields, duplikat, formula, akun, pratinjau tanpa write, binding persetujuan, dan rollback batch pada kegagalan create.
- Frontend pribadi: 13 skenario Chromium lokal dengan API tiruan lulus (empat menu: preview/commit/reload, penolakan baris invalid, reset file, read-only; serta kegagalan commit). Tidak menulis ke database dev/production. Jalankan `tests/pro190-settings-import.e2e.mjs` terhadap Vite lokal dengan `PUBLIC_VITE_API_URL=http://127.0.0.1:4109`; sediakan modul puppeteer-core lewat `PUPPETEER_MODULE_PATH` bila tidak terpasang di repo frontend.
- Svelte check tanpa error; build lulus. Pemeriksaan permission seluruh route lulus; lint file yang berubah tanpa error/warning.
- Suite unit lengkap: 252 suite lulus, delapan suite gagal (enam kasus gagal), dan kegagalan yang sama direproduksi pada commit dasar sebelum PRO-190. Lint global memiliki 61 error lama di luar perubahan ini.
- Postman All Features: 12 request ditambahkan lewat MCP dan dibaca ulang (nama, URL, metode, form-data dan event script). Salinan request ada di `postman/pro190-settings-import.postman_collection.json`; ID request tersimpan di `postman/pro190-mcp-sync.json`. Request belum dieksekusi terhadap database live.
