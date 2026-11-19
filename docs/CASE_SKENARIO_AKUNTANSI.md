# Case Skenario Akuntansi: PT Griya Sejahtera, Januari 2027

Satu bulan transaksi dari awal sampai tutup buku, memakai menu yang sudah ada di sistem. Angka dan nama perusahaan fiktif. Nama akun di jurnal adalah akun default (Pengaturan > Akun Default); nomor akun mengikuti COA site.

Perusahaan: kontraktor perawatan gedung. Menjual jasa perawatan AC, membeli suku cadang dari vendor, punya satu mobil operasional, dan memegang kas kecil Rp 2.000.000. PPN 11%. Presisi desimal 2.

**Pelaku (role default)**

| Orang | Role | Tugas di skenario |
|---|---|---|
| Rina | Receivable Clerk | Penawaran, pesanan, faktur, catat pembayaran masuk |
| Bayu | Payable Clerk | PO, penerimaan, tagihan vendor |
| Dewi | Accountant | Verifikasi tagihan, bayar vendor, jurnal manual, penyusutan, tutup buku |
| Candra | Chief Finance | Menyetujui pembayaran vendor, melihat laporan |
| Eko | Expenditure Clerk | Pemegang kas kecil |
| Sari | Super Admin | Buka kembali periode bila ada koreksi |

---

## Skenario 1: Penjualan sampai piutang lunas (Penjualan)

Pelanggan: **PT Mitra Tower**.

| # | Tanggal | Kejadian | Menu | Oleh |
|---|---|---|---|---|
| 1.1 | 3 Jan | Penawaran perawatan AC 20 unit, 20 x Rp 500.000 = Rp 10.000.000 + PPN | Penjualan > Penawaran | Rina |
| 1.2 | 5 Jan | Customer setuju, penawaran ditandai diterima, dibuat Pesanan, lalu dikonfirmasi | Pesanan Penjualan | Rina |
| 1.3 | 20 Jan | Pekerjaan selesai, pesanan diterbitkan jadi Faktur, termin 30 hari (jatuh tempo 19 Feb) | Faktur Penjualan | Rina |
| 1.4 | 25 Jan | Customer membayar sebagian Rp 5.000.000 via transfer BCA | Pembayaran Masuk | Rina |
| 1.5 | 31 Jan | Cek piutang per customer dan umurnya | Piutang Usaha | Candra |

Faktur: subtotal Rp 10.000.000, PPN Rp 1.100.000, total **Rp 11.100.000**.

Jurnal faktur (1.3):

| Akun | Debit | Kredit |
|---|---|---|
| Piutang Usaha | 11.100.000 | |
| Pendapatan Penjualan | | 10.000.000 |
| PPN Keluaran | | 1.100.000 |

Jurnal pembayaran (1.4):

| Akun | Debit | Kredit |
|---|---|---|
| Bank BCA | 5.000.000 | |
| Piutang Usaha | | 5.000.000 |

Hasil yang harus terlihat:
- Status faktur: Belum Lunas, sisa Rp 6.100.000.
- Laporan Piutang Usaha per 31 Jan: PT Mitra Tower, 1 faktur, total Rp 6.100.000, semua di kolom "Belum jatuh tempo". Klik baris untuk melihat rincian faktur.
- Ubah tanggal "umur piutang per" ke 15 Mar: sisa yang sama pindah ke kolom "1-30 hari" (26 hari lewat). Total piutang tidak berubah.

### Varian 1a: retur penjualan

8 Feb, 2 unit dinilai gagal dan dikreditkan. Rina membuat Retur Penjualan atas faktur (2 x Rp 500.000 + PPN = Rp 1.110.000) dan menerbitkannya.
- Jurnal pembalik dibuat otomatis: Retur Penjualan dan PPN Keluaran didebit, Piutang Usaha dikredit.
- Karena faktur masih punya sisa, retur memotong tagihan faktur: sisa menjadi Rp 4.990.000.
- Bila faktur sudah lunas, retur menjadi saldo kredit customer.

### Varian 1b: tagihan rutin massal

Iuran perawatan bulanan untuk banyak unit: pakai Tagihan Rutin Massal (satu faktur draf per customer untuk charge dan periode yang sama). Sistem menolak membuat ulang faktur untuk customer dan periode yang sudah ditagih.

---

## Skenario 2: Pembelian sampai hutang lunas (Pembelian)

Vendor: **CV Sumber Dingin**, suku cadang AC Rp 4.000.000 + PPN 11% = Rp 4.440.000.

| # | Tanggal | Kejadian | Menu | Oleh |
|---|---|---|---|---|
| 2.1 | 6 Jan | Permintaan pembelian suku cadang, vendor dipilih dari penawaran | Pembelian > Permintaan (PR) | Bayu |
| 2.2 | 7 Jan | PR disetujui, dijadikan PO | Persetujuan PR, Pesanan (PO) | Bayu |
| 2.3 | 12 Jan | Barang datang, dicatat Penerimaan | Penerimaan | Bayu |
| 2.4 | 14 Jan | Tagihan vendor masuk, dibuat dari PO | Tagihan | Bayu |
| 2.5 | 15 Jan | Tagihan diverifikasi AP | Tagihan | Dewi (bukan pembuat bila pemisahan tugas aktif) |
| 2.6 | 28 Jan | Payment voucher dibuat, disetujui, diterbitkan | Pembayaran, Antrean persetujuan | Dewi, Candra |
| 2.7 | 31 Jan | Cek hutang per vendor | Hutang per vendor | Candra |

Jurnal penerimaan barang (2.3), hutang belum ditagih:

| Akun | Debit | Kredit |
|---|---|---|
| Beban (atau Persediaan) suku cadang | 4.000.000 | |
| Hutang Belum Ditagih | | 4.000.000 |

Jurnal verifikasi tagihan (2.5):

| Akun | Debit | Kredit |
|---|---|---|
| Hutang Belum Ditagih | 4.000.000 | |
| PPN Masukan | 440.000 | |
| Hutang Usaha | | 4.440.000 |

Jurnal pembayaran (2.6):

| Akun | Debit | Kredit |
|---|---|---|
| Hutang Usaha | 4.440.000 | |
| Bank BCA | | 4.440.000 |

Hasil yang harus terlihat:
- Setelah 2.5, Hutang per vendor menampilkan CV Sumber Dingin Rp 4.440.000.
- Setelah 2.6 disetujui dan diterbitkan, hutang hilang dari laporan dan tagihan berstatus Lunas.
- Dewi tidak bisa memverifikasi atau menerbitkan dokumen yang ia buat sendiri bila pemisahan tugas aktif.

---

## Skenario 3: Kas kecil (Kas Kecil)

| # | Tanggal | Kejadian | Oleh |
|---|---|---|---|
| 3.1 | 2 Jan | Dana kas kecil dibentuk Rp 2.000.000 | Dewi |
| 3.2 | 10 Jan | Voucher beli ATK Rp 150.000, disetujui sesuai Alur Persetujuan | Eko |
| 3.3 | 24 Jan | Kasbon Rp 300.000 untuk perjalanan teknisi, diverifikasi Finance | Eko, Dewi |
| 3.4 | 30 Jan | Opname kas, selisih dicatat, lalu reimbursement top-up | Eko, Building Manager, Chief Finance |

Pola jurnal: voucher menambah beban dan mengurangi kas kecil; reimbursement memindahkan dana dari bank ke kas kecil.

---

## Skenario 4: Aset dan penyusutan (Asset)

- 4 Jan: mobil operasional dicatat sebagai aset, Rp 240.000.000, umur 8 tahun (garis lurus), vendor diambil dari kontak.
- Akhir Jan: penyusutan bulanan Rp 2.500.000 dijurnal otomatis oleh scheduler: Beban Penyusutan didebit, Akumulasi Penyusutan dikredit.
- Dilanjutkan bulan berikutnya tanpa input manual.

---

## Skenario 5: Jurnal manual dan koreksi (Jurnal)

- 31 Jan, Dewi menjurnal beban listrik gedung yang belum ditagih, Rp 3.000.000 (Beban Listrik di debit, Hutang Lain-lain di kredit).
- Jurnal salah akun: gunakan void (jurnal dibalik), bukan hapus, supaya jejak audit tetap ada.
- Jurnal ke akun induk (head account) ditolak; hanya sub akun yang bisa diposting.

---

## Skenario 6: Laporan dan tutup buku (Laporan, Lock Period)

| # | Langkah | Hasil yang diharapkan |
|---|---|---|
| 6.1 | Neraca Saldo per 31 Jan | Total debit sama dengan total kredit |
| 6.2 | Laba Rugi Januari | Pendapatan Rp 10.000.000 (setelah retur 1a: Rp 9.000.000), beban suku cadang Rp 4.000.000, beban penyusutan Rp 2.500.000, beban listrik Rp 3.000.000, ATK |
| 6.3 | Neraca | Piutang Usaha sama dengan total laporan Piutang Usaha; Hutang Usaha sama dengan total Hutang per vendor |
| 6.4 | Arus Kas | Kas masuk Rp 5.000.000 dari customer, kas keluar Rp 4.440.000 ke vendor |
| 6.5 | Dewi mengunci periode Januari (Tutup Buku) | Transaksi bertanggal Januari ditolak |
| 6.6 | Rina mencoba membuat faktur bertanggal 28 Jan | Ditolak karena periode terkunci |
| 6.7 | Ada koreksi, Sari membuka kembali periode | Hanya Super Admin yang bisa; Dewi tidak |

Titik cek silang yang paling penting: **saldo akun Piutang Usaha di Neraca harus sama dengan total laporan Piutang Usaha**, dan **saldo Hutang Usaha harus sama dengan total laporan Hutang per vendor**. Selisih berarti ada jurnal manual ke akun itu atau faktur yang tidak lewat modul penjualan.

---

## Skenario uji hak akses

| Percobaan | Hasil |
|---|---|
| Rina membuka Laporan Piutang Usaha | Bisa (Receivable Clerk mewarisi hak Penjualan, termasuk Laporan Penjualan) |
| Rina membuat PO | Tidak bisa (tidak punya hak Pembelian) |
| Bayu menyetujui pembayaran vendor | Tidak bisa, kecuali diberi lewat Alur Persetujuan |
| Eko melihat faktur penjualan | Tidak bisa |
| Candra melihat Hutang per vendor dan Piutang Usaha | Bisa (hak baca laporan) |

---

## Catatan

- Jurnal di dokumen ini adalah pola yang diharapkan dari aturan sistem. Jalankan skenario di data uji dan cocokkan dengan Riwayat Jurnal sebelum dipakai sebagai bahan pelatihan.
- Skenario stok belum disertakan karena modul stok baru tahap awal (gudang dan buku stok).
- Jangan jalankan di DB dev bersama; pakai site uji.
