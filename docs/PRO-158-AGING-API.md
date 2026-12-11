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
- Ringkasan/totals mengikuti filter. `reconciliation` selalu seluruh site agar pencarian tidak menghasilkan selisih palsu: `scope=site`, `invoiceBalance`, `ledgerBalance`, `difference=invoiceBalance-ledgerBalance`, `status`, `accounts`, `journals` (jurnal di luar dokumen teridentifikasi), `ledgerUrl` (API buku besar). Selisih tidak disembunyikan.
- `outsideAging` AP berisi saldo akun retensi 2-10160 dan barang diterima belum ditagih 2-10150 beserta turunannya, dihitung terpisah. Akun hutang utama berasal dari mapping accounts_payable, payableAccount faktur, serta 2-10200 dan keluarga 2-10000. Default seed backend adalah 2-20200: jangan hardcode akun prototipe di FE.
- `groupBy=unit` memakai kontak bertipe Unit yang sudah ada; kontak tanpa data unit masuk grup “Tanpa unit”. Backend belum menyimpan hubungan tower/unit terpisah di pelanggan.
- Data legacy tanpa jurnal atau timestamp pembatalan diberi peringatan, bukan dinyatakan pasti cocok. Tidak ada migrasi atau penulisan saldo.
- 400 untuk tanggal/kelompok/filter tidak valid atau batas volume; 401 belum login; 403 tanpa hak. Export berisi seluruh hasil filter, bukan halaman tabel. PDF A4 landscape, ringkasan + lampiran; Excel dua sheet; CSV per faktur. Nama `umur-piutang-YYYY-MM-DD.ext` / `umur-hutang-YYYY-MM-DD.ext`.
