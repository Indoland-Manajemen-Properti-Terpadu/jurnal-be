# PRO-201 — Impor Permintaan Pembelian

Frontend pribadi: AccountingSandbox, halaman `/purchase/requests` → **Buat Permintaan → Impor Permintaan**. Modal memakai alur impor master data yang sama: unduh, unggah, periksa, simpan. Setelah berhasil daftar dimuat ulang dan tersedia tautan ke setiap draf untuk dibuka serta diajukan melalui alur verifikasi biasa.

## Kontrak API

| Method | Endpoint | Hak JP-PURCH-FPPBJ | Hasil |
| --- | --- | --- | --- |
| GET | `/v1/purchase-requests/import/template` | create + read | XLSX dengan dropdown barang/jasa, satuan, gudang site terbaru |
| POST | `/v1/purchase-requests/import` | create | Pratinjau tanpa menyimpan |
| POST | `/v1/purchase-requests/commit/import` | create | Membuat seluruh draf dalam satu transaksi |

Gunakan Bearer token pengguna. Site dan pembuat mengikuti identitas login, bukan input file. Upload memakai multipart field `file`, maksimal 5 MB, `.xlsx` atau CSV UTF-8, maksimal 5.000 baris data. Commit juga memerlukan `previewToken`; unggah file asli yang sama. Jangan menetapkan Content-Type multipart secara manual.

Pratinjau mengembalikan envelope `{code,message,data}`. `data` berisi `totalRows`, `validRows`, `invalidRows`, `totalRequests`, `canImport`, `columns`, `rows[{rowNumber,values,errors[{field,message}]}]`, dan `previewToken`. Baris Excel asli tetap dipertahankan. Satu baris salah membuat seluruh file tidak dapat disimpan dan token menjadi null. Tanggal ditampilkan sebagai YYYY-MM-DD.

Token berlaku 30 menit dan terikat site, pengguna, file serta hasil resolusi data referensi. Commit membaca dan memvalidasi ulang file/data terbaru dalam transaksi yang sama dengan penomoran, pembuatan draf, activity dan receipt impor. Impor bersamaan diserialkan per site. Response 201: `{imported,importedLines,failed:0,requests:[{id,transactionNumber,status:'DRAFT'}]}`; `imported` menghitung draf, bukan baris barang. Token/file/data berubah menghasilkan 400. File yang sudah selesai menghasilkan 409 `IMPORT_ALREADY_COMPLETED`.

## Aturan file

- Header: Keperluan, Tanggal Permintaan, Dibutuhkan Pada, Lokasi Kirim, Catatan, Barang / Jasa, Spesifikasi, Qty, Satuan, Nomor Memo, Tanggal Memo. Tidak ada harga atau nomor permintaan.
- Keperluan dan kedua tanggal yang sama membentuk satu permintaan. Ketiganya wajib, demikian pula Barang / Jasa dan Qty.
- Tanggal menerima YYYY-MM-DD, DD/MM/YYYY atau sel tanggal Excel. Tanggal permintaan tidak boleh melewati hari ini di Asia/Jakarta; tanggal dibutuhkan tidak boleh sebelumnya; tanggal memo tidak boleh setelah tanggal permintaan.
- Pilih barang/jasa dari katalog site. SKU · nama membedakan produk bernama sama. Nama unik atau SKU juga diterima. Satuan dan gudang harus ada pada site; gudang harus aktif.
- Lokasi kosong memakai gudang utama untuk barang; permintaan jasa saja tidak memakai gudang. Satuan kosong memakai satuan beli lalu satuan dasar produk.
- Lokasi, catatan dan memo diisi pada baris pertama grup. Baris berikutnya boleh kosong atau mengulang nilai yang sama.
- Qty minimal 1. Angka Excel asli dan teks desimal bertitik diterima. Teks ambigu seperti `1.000`, pemisah ribuan, notasi ilmiah dan rumus ditolak. Rumus di kolom tambahan juga ditolak.
- Barang + spesifikasi yang sama tidak boleh diulang dalam satu permintaan. Isi yang sama dengan permintaan site yang belum dibatalkan ditolak, termasuk bila urutan item berubah. File yang sudah berhasil tidak dapat diunggah ulang.

## Postman dan verifikasi

Koleksi [All Features](https://go.postman.co/collection/30956136-e8bf2dec-4d61-4eaf-9669-100bd9b51f7c) → Purchase (Pembelian) → **13. PRO-201 · Impor Permintaan Pembelian** diperbarui via MCP. Lima request mencakup template, preview, commit, campuran valid/invalid, dan unggah ulang; empat contoh respons diberi label contoh kontrak. Salinan versioned ada di `postman/pro201-purchase-request-import.postman_collection.json`.

Pemeriksaan lokal:

- `npm run check:permissions`: 570 route lulus.
- Tes rules/service impor dan regresi impor produk: 94 tes lulus; tidak memakai DB bersama.
- Seluruh unit backend: 258 suite / 2.522 tes lulus. Sembilan suite gagal (7 tes gagal); kesembilan suite telah dijalankan ulang pada commit awal `origin/dev` dan gagal dengan hasil yang sama. Kegagalan lama berada di trial balance, aging report, report precision, referensi/proteksi/edit akun, PDF stok opname serta plugin paginate/toJSON.
- Lint file perubahan lulus. Lint seluruh backend masih memiliki 63 error lama di luar file perubahan.
- Frontend: typecheck 0 error (60 warning lama), build lulus, 2 skenario browser lokal dengan API mock serta 13 tes regresi export/periode lulus.
- Sembilan pemeriksaan HTTP lokal memverifikasi 401 anonim, 403 tanpa hak create, dan validasi upload setelah guard. Tidak ada koneksi ke DB dev/staging/production.

Impor serta submit ke DB bersama belum dijalankan. QA perlu menguji file tiga baris menjadi dua draf bernomor berurutan, membuka/mengajukan draf, file campuran tanpa simpan sebagian, dan file yang sama dua kali. Rilis production memerlukan promosi backend dan integrasi frontend production oleh tim terkait.
