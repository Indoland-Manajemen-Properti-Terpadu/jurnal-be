# PRO-158 — Kontrak laporan umur

Laporan posisi per tanggal Jakarta, terpisah dari meja kerja. Kontrak baru:

- GET `/v1/reports/receivable-aging`: permission `JP-GL-AR-AGING` read.
- GET `/v1/reports/payable-aging`: permission `JP-GL-AP-AGING` read.
- Masing-masing memiliki `/export/pdf`, `/export/xlsx`, `/export/csv`, dan `/print` (PDF inline), permission read yang sama.
- Query `asOf=YYYY-MM-DD` (default hari ini Jakarta, tidak boleh masa depan), `groupBy=party|invoice|unit` (unit hanya AR), `search` (nama/kode kontak atau nomor faktur), `partyId` (opsional, ID kontak).
- Auth Bearer dan header site mengikuti aplikasi. Token API eksternal tidak diberi akses.
- Sukses JSON `{code:200,message,data}`. `data` berisi `kind`, `asOf`, `precision`, `groupBy`, `buckets`, `summary`, `rows` (dengan `invoices`), `invoices`, `totals`, `percentages`, `reconciliation`, `outsideAging`, `futureInvoices`, `warnings`.
- Kelompok umur memakai kunci BE bersama: `current`, `days1to30`, `days31to60`, `days61to90`, `over90`. Alias prototipe FE: d30/d60/d90/old. Hari jatuh tempo masih current.
- Saldo historis direkonstruksi dari jurnal invoice dan kejadian pembayaran/retur/kredit yang tanggal pembukuannya <= akhir asOf. Jurnal pembalik mengikuti tanggal transaksi pembalik; sistem saat ini dapat membalik ke tanggal jurnal asal. Status sekarang tidak menghapus sejarah. PV draft tidak mengurangi hutang, tanggal pengajuan PR bukan tanggal pembayaran.
- Retur AP memakai nilai retur penuh agar kredit vendor yang tersisa tetap menjadi sisa negatif pada faktur sumber. Refund mengurangi retur net; pemakaian kredit pada faktur lain dipindahkan dari faktur sumber ke tujuan tanpa menggandakan efek buku besar. `creditAppliedAmount` pada sumber dapat negatif.
- Angka uang memakai `precision` site (0–4). Total dihitung dari nilai mentah, baru dibulatkan. Saldo negatif dipertahankan. `paidAmount` adalah pembayaran kas per tanggal; retur dan kredit terpisah.
- Ringkasan/totals mengikuti filter. `reconciliation` selalu seluruh site agar pencarian tidak menghasilkan selisih palsu: `scope=site`, `invoiceBalance`, `ledgerBalance`, `difference=invoiceBalance-ledgerBalance`, `status`, `accounts`, `journals` (kontribusi selisih per jurnal) dan `adjustments` (kontribusi dokumen tanpa jurnal), `ledgerUrl` (API buku besar). Selisih tidak disembunyikan.
- `outsideAging` AP mengikuti mapping retensi / barang diterima belum ditagih serta kode seed 2-10151 / 2-10150 (termasuk retensi legacy 2-10160). Akun kontrol hanya daun berkategori AR/AP yang lolos pengecualian peran akun; referensi kontak/dokumen yang keliru tidak otomatis dipercaya. Keluarga biaya akrual 2-10000 dan turunannya tidak termasuk kontrol hutang. Jangan hardcode akun di FE.
- `groupBy=unit` memakai kontak bertipe Unit yang sudah ada; kontak tanpa data unit masuk grup “Tanpa unit”. Backend belum menyimpan hubungan tower/unit terpisah di pelanggan.
- Data legacy tanpa jurnal atau timestamp pembatalan diberi peringatan, bukan dinyatakan pasti cocok. Tidak ada migrasi atau penulisan saldo.
- 400 untuk tanggal/kelompok/filter tidak valid atau batas volume; 401 belum login; 403 tanpa hak. Export berisi seluruh hasil filter, bukan halaman tabel. PDF A4 landscape, ringkasan + lampiran; Excel dua sheet; CSV per faktur. Nama `umur-piutang-YYYY-MM-DD.ext` / `umur-hutang-YYYY-MM-DD.ext`.

## Koreksi review Raga (15 Desember 2026)

Kontrak koreksi sebelum implementasi:

- Meja kerja AR (ringkasan, pelanggan, faktur dan drawer) serta hutang per vendor menggunakan snapshot faktur yang sama dengan laporan umur pada tanggal yang sama. Nilai negatif tetap masuk. Sesuai spesifikasi, total meja kerja AR hari ini tetap mencakup dokumen masa depan, dengan komponen terpisah yang tidak masuk kelompok umur atau rekonsiliasi. Bentuk respons lama dipertahankan.
- Akun kontrol harus berupa akun daun berkategori AR/AP. Mapping/dokumen/kontak tidak boleh memasukkan kas/bank, biaya, piutang karyawan, akrual biaya, retensi atau barang diterima belum ditagih. Akun induk hanya menentukan cakupan turunannya, tidak dihitung sebagai posting kontrol.
- Retensi dan barang diterima belum ditagih mengikuti mapping `purchase_retention_payable` / `purchase_unbilled_payable`, dengan kode seed sebagai fallback. Kode retensi legacy tetap dikecualikan dari akun kontrol.
- Pembayaran/retur dengan jurnal menggunakan mutasi bersih akun kontrol pada jurnal tersebut, satu kali per jurnal; nilai dokumen menjadi fallback berperingatan jika jurnal kontrol tidak tersedia. Pembayaran multi-faktur dialokasikan menurut proporsi alokasi faktur yang tersimpan dan selisih alokasi dilaporkan.
- `reconciliation.journals[].amount` tetap berarti mutasi buku besar. Tambahan `differenceAmount` berarti kontribusi terhadap `invoiceBalance-ledgerBalance`, dengan `accounts` (kode/nama/debit/kredit), `invoiceIds`, dan alasan. `reconciliation.adjustments` memuat komponen dokumen tanpa jurnal. Jumlah seluruh `differenceAmount` harus sama dengan `difference`; `explainedDifference` dan `unexplainedDifference` menyatakan pemeriksaan ini.
- PDF tetap lengkap: satu tabel rincian dengan header berulang dan subtotal inline per grup; peringatan sejenis diringkas agar tidak mencetak ribuan catatan yang sama. Persentase memakai format Indonesia.

## Faktur lama dan muat cepat (PRO-192, 30 Desember 2026)

- "Sudah Dibayar" hasil impor (`initialPaidAmount`) mengurangi sisa faktur sejak tanggal faktur. Pembayaran itu diterima sebelum mulai memakai aplikasi, jadi tidak punya dokumen pembayaran maupun jurnal.
- Jurnal denda dan penyesuaian sebelum 10 November 2026 tidak menyimpan fakturnya. Jurnal itu ditautkan lewat teks sistem pada baris jurnalnya (`Penambahan Denda Keterlambatan Invoice <nomor>`, dan seterusnya) dan dihitung mulai tanggal jurnalnya.
- Query baru `detail=summary|full` (bawaan `full`, respons lama tidak berubah). `summary` hanya berpengaruh pada `/receivable-aging` untuk hari ini tanpa filter tag: baris dibaca dari saldo faktur, sumber yang sama dengan Piutang Usaha, dan saldo buku besar dijumlahkan di database. Respons `summary` tidak memuat `invoices` (sudah ada di `rows[].invoices`), `warnings`, serta `journals`, `adjustments`, `explainedDifference` dan `unexplainedDifference` di `reconciliation`. Tanggal lampau tetap dijawab lengkap.

## Ekspor data penuh (PRO-192, 31 Desember 2026)

- Ekspor dan cetak `/receivable-aging` untuk hari ini memakai sumber yang sama dengan `detail=summary`, karena berkasnya tidak memuat rincian jurnal. Tanggal lampau tetap dihitung dari jurnal. `/payable-aging` tidak berubah.
- `htmlToPdf` memecah tabel berlebar tetap yang lebih dari 500 baris menjadi beberapa tabel. Setiap bagian mulai di halaman baru dengan kepala kolom yang sama, dan total tetap di bagian terakhir. PDF sebesar itu dibuat tanpa tag aksesibilitas. Tanpa ini Chromium butuh sekitar 2 GB untuk 3.254 faktur dan gagal dengan "Printing failed"; sekarang sekitar 0,8 GB. Ini juga berlaku untuk ekspor PDF daftar Penjualan.

## Tampilan terpisah, posisi tersimpan, dan ekspor di belakang (PRO-209, 31 Desember 2026)

Endpoint lama tidak berubah. Endpoint baru di bawah `/v1/reports/receivable-aging` dan `/v1/reports/payable-aging`, semuanya cukup hak read menu yang sama. `asOf`, `tagIds`, dan `untagged` berlaku di semua endpoint.

- GET `/overview`: `summary`, `aging` (nilai dan jumlah faktur per kelompok umur), `reconciliation` tanpa rincian jurnal, `outsideAging`. `futureInvoices` hanya ada untuk hari ini. Selalu seluruh laporan, tidak mengikuti pencarian.
- GET `/rows`: satu halaman tabel. Query `groupBy`, `search`, `bucket`, `page`, `limit` (bawaan 50, maksimal 100). `totals` dan `percentages` menghitung semua baris hasil saringan, bukan halaman itu saja. Dengan `groupBy=invoice` tiap baris memuat `invoice`.
- GET `/invoices`: faktur satu baris. Query `groupId` (ID baris, atau `unassigned`), `groupBy=party|unit`, `search`, `bucket`.
- POST `/exports` dengan `{ format: pdf|xlsx|csv, asOf }`: menjawab 202 dan membuat berkas di belakang, satu per satu. Setelah selesai pengguna mendapat notifikasi `REPORT_EXPORT` dengan tautan `?export=<id>`. GET `/exports/:id` memberi status, GET `/exports/:id/file` berkasnya. Hanya untuk pembuatnya, disimpan 24 jam, maksimal 15 MB. Ekspor yang terputus karena server dimulai ulang berstatus gagal setelah 10 menit dan bisa langsung diekspor ulang.

**Posisi tersimpan.** Semua tampilan dan ekspor satu tanggal dibuat dari satu posisi (`agingReport.position.js`), jadi totalnya sama. Posisi disimpan di memori proses (`agingReport.cache.js`) dan diperiksa ke database di setiap permintaan:

- Hari ini: perubahan apa pun pada faktur, pembayaran, retur, jurnal, kontak, akun, atau pengaturan membuatnya dihitung ulang.
- Tanggal lampau: hanya data bertanggal sampai tanggal itu yang membuatnya dihitung ulang. Pembayaran hari ini untuk faktur lama tidak mengubah posisi lampau, sedangkan pembayaran bertanggal lampau mengubahnya. Field dokumen yang ikut dibandingkan ada di `agingReport.signature.js`; tambahkan field baru di sana bila perhitungan mulai membacanya.
- Akun dibandingkan dari isinya (nomor, nama, kategori, hierarki), karena setiap jurnal memperbarui saldo di dokumen akun.
- Selain itu pemeriksaan memakai `updatedAt`. Skrip yang menulis langsung ke koleksi harus ikut mengisi `updatedAt`. Batas umur posisi 6 jam.
- Akhir bulan lalu dan akhir tahun lalu dihitung di belakang setelah 5 detik tanpa permintaan laporan, supaya pilihan periode itu langsung tampil tanpa menahan laporan yang sedang ditunggu pengguna.

**Data sumber tersimpan.** Menghitung posisi yang belum ada (tanggal baru, atau data lampau berubah) memakai baris faktur, pembayaran, retur, dan jurnal yang disimpan di worker (`agingReport.source.js`). Permintaan berikutnya hanya membaca yang tertulis sejak pembacaan terakhir.

- Yang disimpan adalah dokumen sumber, bukan saldo. Hitungan tetap dijalankan penuh untuk setiap tanggal, jadi tidak ada saldo yang harus dijaga saat periode dibuka kembali.
- Salinannya ada di koleksi `agingsources`, supaya server yang baru menyala tidak membaca semuanya lagi. Koleksi ini aman dihapus kapan saja.
- Dokumen yang dihapus atau dipulihkan ketahuan dari jumlah dokumen per site. Yang dibandingkan lalu hanya ID-nya, jadi tidak semuanya dibaca ulang. Jumlah dan nilai baris jurnal dicocokkan ke buku besar di database setelah server menyala dan setiap satu jam; hanya bila tetap tidak cocok semuanya dibaca ulang.
- Field baru yang dibaca perhitungan harus ditambahkan ke daftar field di `agingReport.source.js`. Salinan lama otomatis tidak dipakai. Naikkan `FORMAT` bila aturan `keep` berubah.
