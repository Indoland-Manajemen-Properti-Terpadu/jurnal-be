# Data Uji Laporan Keuangan: PT Contoh Pengelola Properti, Oktober–November 2026

Dokumen ini adalah **sumber kebenaran** data uji untuk semua laporan keuangan (Neraca Saldo, Laba Rugi, Neraca, Buku Besar, Jurnal Umum). Setiap angka punya bukti dokumen fiktif, setiap jurnal seimbang, dan hasil laporan yang diharapkan sudah dihitung dari data ini sehingga bisa dicocokkan dengan hasil sistem. Perusahaan dan angka fiktif.

> **Pakai site khusus untuk data ini.** Jangan dicampur dengan data uji lain (TEST/, DEMO-, E2E-): angka di bagian 6 hanya benar bila jurnal di site hanya yang tercantum di sini.

## 1. Prinsip

1. **Setiap jurnal punya bukti.** Kolom "Bukti" adalah nomor dokumen sumber (faktur, tagihan, bukti kas, berita acara); tanpa bukti, jurnal tidak boleh masuk.
2. **Angka bulat dan bisa dihitung tangan**, supaya selisih sekecil apa pun kelihatan.
3. **Saldo awal seimbang** dan berasal dari neraca per 30 September 2026 (bagian 4).
4. **Tidak ada plug.** Tidak ada jurnal penyeimbang tanpa dokumen.
5. **Hanya akun yang bisa diposting** (bukan head account), nama dan nomor sama dengan COA site.
6. Presisi desimal 2, format angka negatif kurung (Pengaturan umum).

## 2. Perusahaan dan periode

| | |
|---|---|
| Perusahaan | PT Contoh Pengelola Properti (fiktif) |
| Usaha | Pengelolaan apartemen: iuran pengelolaan lingkungan (IPL) dari tenant, biaya listrik dan air dibayar pengelola |
| Periode | 1 Oktober – 30 November 2026 (dua bulan, supaya pembanding "periode sebelumnya" bisa diuji) |
| Saldo awal | per 30 September 2026 |
| Mata uang | Rupiah |

## 3. Akun yang dipakai

| Kode | Nama | Kelompok | Saldo normal |
|---|---|---|---|
| 1-10001 | Kas Kecil Badan Pengelola | Kas & Bank | Debit |
| 1-10002 | Kas Kecil Kasir | Kas & Bank | Debit |
| 1-10003 | Bank Mandiri | Kas & Bank | Debit |
| 1-10004 | Bank BCA | Kas & Bank | Debit |
| 1-10110 | Piutang Lainnya (Cash Advance) | Akun Piutang | Debit |
| 1-10300 | Persediaan | Persediaan | Debit |
| 1-20004 | Inventaris & Peralatan Kantor | Aktiva Tetap | Debit |
| 1-20104 | Akum. Peny. Inventaris & Peralatan Kantor | Depresiasi & Amortisasi | Kredit |
| 2-10150 | Barang Diterima Belum Ditagih | Kewajiban Lancar Lainnya | Kredit |
| 2-10200 | Hutang Lainnya | Akun Hutang | Kredit |
| 3-10000 | Ekuitas Saldo Awal | Ekuitas | Kredit |
| 3-10002 | Laba Ditahan | Ekuitas | Kredit |
| 4-10001 | Pend. IPL Ruang Apartemen - Town House | Pendapatan | Kredit |
| 4-30001 | Retur Penjualan | Pendapatan | Debit |
| 5-10001 | Biaya Listrik - Termasuk Common Area | Harga Pokok Penjualan | Debit |
| 5-10002 | Biaya Air PAM - Termasuk Common Area | Harga Pokok Penjualan | Debit |
| 6-10002 | Lembur | Beban | Debit |
| 6-50002 | Biaya Peny. Inventaris & Peralatan Kantor | Beban | Debit |
| 6-60006 | Beban Kerusakan Persediaan | Beban | Debit |
| 7-10003 | Pendapatan Lainnya | Pendapatan Lainnya | Kredit |
| 8-20003 | Beban Pajak Tangguhan | Beban Lainnya | Debit |

Pemetaan akun default yang dipakai modul: pendapatan penjualan 4-10001, retur penjualan 4-30001, piutang 1-10110, hutang 2-10200, barang diterima belum ditagih 2-10150, persediaan 1-10300.

## 4. Saldo awal (30 September 2026)

Bukti: Neraca per 30 September 2026 (dokumen BA-SALDO-AWAL-2026-09, ditandatangani pimpinan keuangan). Dicatat sebagai jurnal saldo awal tanggal 30 September 2026.

| Kode | Akun | Debit | Kredit | Sumber bukti |
|---|---|--:|--:|---|
| 1-10001 | Kas Kecil Badan Pengelola | 20.000.000 | – | Berita acara kas kecil |
| 1-10002 | Kas Kecil Kasir | 5.000.000 | – | Berita acara kas kecil |
| 1-10003 | Bank Mandiri | 300.000.000 | – | Rekening koran Mandiri |
| 1-10004 | Bank BCA | 150.000.000 | – | Rekening koran BCA |
| 1-10110 | Piutang Lainnya (Cash Advance) | 40.000.000 | – | Rincian piutang (usia faktur) |
| 1-10300 | Persediaan | 25.000.000 | – | Stok opname 30 Sep |
| 1-20004 | Inventaris & Peralatan Kantor | 120.000.000 | – | Daftar aset tetap |
| 1-20104 | Akum. Peny. Inventaris & Peralatan Kantor | – | 30.000.000 | Daftar aset tetap (12 bulan x 2,5 jt) |
| 2-10200 | Hutang Lainnya | – | 35.000.000 | Rincian hutang vendor |
| 3-10000 | Ekuitas Saldo Awal | – | 500.000.000 | Akta modal disetor |
| 3-10002 | Laba Ditahan | – | 95.000.000 | Laporan laba ditahan tahun lalu |
| | **Total** | **660.000.000** | **660.000.000** | Seimbang |

Catatan: aset tetap Rp 120.000.000 disusutkan 48 bulan (garis lurus, tanpa nilai sisa) = Rp 2.500.000 per bulan; akumulasi 12 bulan = Rp 30.000.000.

## 5. Transaksi (19 jurnal)

Urutan memasukkan: sesuai tanggal. Semua jurnal ACTIVE, tidak ada yang di-void.

| No | Tanggal | Bukti | Menu | Uraian | Jurnal (D = debit, K = kredit) |
|---|---|---|---|---|---|
| T01 | 2026-10-03 | INV/2026/10/001 | Penjualan > Faktur | Iuran IPL Oktober tenant A | D 1-10110 30.000.000<br>K 4-10001 30.000.000 |
| T02 | 2026-10-05 | INV/2026/10/002 | Penjualan > Faktur | Iuran IPL Oktober tenant B | D 1-10110 20.000.000<br>K 4-10001 20.000.000 |
| T03 | 2026-10-10 | PAY/2026/10/001 | Penjualan > Pembayaran | Tenant A melunasi INV/2026/10/001 ke Bank Mandiri | D 1-10003 30.000.000<br>K 1-10110 30.000.000 |
| T04 | 2026-10-12 | GR/2026/10/001 | Pembelian > Penerimaan barang | Terima suku cadang dari vendor (belum ditagih) | D 1-10300 10.000.000<br>K 2-10150 10.000.000 |
| T05 | 2026-10-14 | BILL/2026/10/001 | Pembelian > Tagihan vendor | Vendor menagih GR/2026/10/001 | D 2-10150 10.000.000<br>K 2-10200 10.000.000 |
| T06 | 2026-10-15 | EXP/2026/10/001 | Biaya | Tagihan listrik PLN Oktober | D 5-10001 12.000.000<br>K 2-10200 12.000.000 |
| T07 | 2026-10-18 | EXP/2026/10/002 | Biaya | Tagihan air PAM Oktober | D 5-10002 3.000.000<br>K 2-10200 3.000.000 |
| T08 | 2026-10-20 | PAYEXP/2026/10/001 | Biaya > Pembayaran | Bayar tagihan listrik dan air dari Bank Mandiri | D 2-10200 15.000.000<br>K 1-10003 15.000.000 |
| T09 | 2026-10-25 | RTR/2026/10/001 | Penjualan > Retur | Retur sebagian INV/2026/10/002 (tenant B) | D 4-30001 2.000.000<br>K 1-10110 2.000.000 |
| T10 | 2026-10-31 | JU/2026/10/001 | Jurnal Umum | Penyusutan inventaris Oktober (120 jt / 48 bulan) | D 6-50002 2.500.000<br>K 1-20104 2.500.000 |
| T11 | 2026-10-31 | JU/2026/10/002 | Jurnal Umum | Lembur petugas Oktober dari kas kecil | D 6-10002 4.000.000<br>K 1-10001 4.000.000 |
| T12 | 2026-11-02 | INV/2026/11/001 | Penjualan > Faktur | Iuran IPL November tenant A | D 1-10110 40.000.000<br>K 4-10001 40.000.000 |
| T13 | 2026-11-08 | PAY/2026/11/001 | Penjualan > Pembayaran | Tenant B melunasi sisa INV/2026/10/002 (20 jt - retur 2 jt) ke Bank BCA | D 1-10004 18.000.000<br>K 1-10110 18.000.000 |
| T14 | 2026-11-12 | SO/2026/11/001 | Gudang > Stok opname | Suku cadang rusak (selisih opname) | D 6-60006 500.000<br>K 1-10300 500.000 |
| T15 | 2026-11-15 | PAYBILL/2026/11/001 | Pembelian > Pembayaran tagihan | Bayar BILL/2026/10/001 dari Bank Mandiri | D 2-10200 10.000.000<br>K 1-10003 10.000.000 |
| T16 | 2026-11-24 | AST/2026/11/001 | Aset > Perolehan | Beli laptop Rp 15 jt dari Bank Mandiri (penyusutan mulai Desember) | D 1-20004 15.000.000<br>K 1-10003 15.000.000 |
| T17 | 2026-11-27 | JU/2026/11/001 | Jurnal Umum | Bunga jasa giro Bank Mandiri November | D 1-10003 700.000<br>K 7-10003 700.000 |
| T18 | 2026-11-28 | JU/2026/11/002 | Jurnal Umum | Setor pajak penghasilan dari Bank Mandiri | D 8-20003 2.000.000<br>K 1-10003 2.000.000 |
| T19 | 2026-11-30 | JU/2026/11/003 | Jurnal Umum | Penyusutan inventaris November (120 jt / 48 bulan) | D 6-50002 2.500.000<br>K 1-20104 2.500.000 |

Total debit jurnal transaksi Oktober: Rp 138.500.000 (11 jurnal); November: Rp 88.700.000 (8 jurnal). Kedua angka ini harus sama dengan total mutasi debit di Neraca Saldo.

## 6. Hasil yang diharapkan

### 6.1 Neraca Saldo Oktober (1–31 Okt 2026)

| Kode | Akun | Awal D | Awal K | Mutasi D | Mutasi K | Akhir D | Akhir K |
|---|---|--:|--:|--:|--:|--:|--:|
| 1-10001 | Kas Kecil Badan Pengelola | 20.000.000 | – | – | 4.000.000 | 16.000.000 | – |
| 1-10002 | Kas Kecil Kasir | 5.000.000 | – | – | – | 5.000.000 | – |
| 1-10003 | Bank Mandiri | 300.000.000 | – | 30.000.000 | 15.000.000 | 315.000.000 | – |
| 1-10004 | Bank BCA | 150.000.000 | – | – | – | 150.000.000 | – |
| 1-10110 | Piutang Lainnya (Cash Advance) | 40.000.000 | – | 50.000.000 | 32.000.000 | 58.000.000 | – |
| 1-10300 | Persediaan | 25.000.000 | – | 10.000.000 | – | 35.000.000 | – |
| 1-20004 | Inventaris & Peralatan Kantor | 120.000.000 | – | – | – | 120.000.000 | – |
| 1-20104 | Akum. Peny. Inventaris & Peralatan Kantor | – | 30.000.000 | – | 2.500.000 | – | 32.500.000 |
| 2-10150 | Barang Diterima Belum Ditagih | – | – | 10.000.000 | 10.000.000 | – | – |
| 2-10200 | Hutang Lainnya | – | 35.000.000 | 15.000.000 | 25.000.000 | – | 45.000.000 |
| 3-10000 | Ekuitas Saldo Awal | – | 500.000.000 | – | – | – | 500.000.000 |
| 3-10002 | Laba Ditahan | – | 95.000.000 | – | – | – | 95.000.000 |
| 4-10001 | Pend. IPL Ruang Apartemen - Town House | – | – | – | 50.000.000 | – | 50.000.000 |
| 4-30001 | Retur Penjualan | – | – | 2.000.000 | – | 2.000.000 | – |
| 5-10001 | Biaya Listrik - Termasuk Common Area | – | – | 12.000.000 | – | 12.000.000 | – |
| 5-10002 | Biaya Air PAM - Termasuk Common Area | – | – | 3.000.000 | – | 3.000.000 | – |
| 6-10002 | Lembur | – | – | 4.000.000 | – | 4.000.000 | – |
| 6-50002 | Biaya Peny. Inventaris & Peralatan Kantor | – | – | 2.500.000 | – | 2.500.000 | – |
| | **Total** | **660.000.000** | **660.000.000** | **138.500.000** | **138.500.000** | **722.500.000** | **722.500.000** |

### 6.2 Neraca Saldo November (1–30 Nov 2026)

| Kode | Akun | Awal D | Awal K | Mutasi D | Mutasi K | Akhir D | Akhir K |
|---|---|--:|--:|--:|--:|--:|--:|
| 1-10001 | Kas Kecil Badan Pengelola | 16.000.000 | – | – | – | 16.000.000 | – |
| 1-10002 | Kas Kecil Kasir | 5.000.000 | – | – | – | 5.000.000 | – |
| 1-10003 | Bank Mandiri | 315.000.000 | – | 700.000 | 27.000.000 | 288.700.000 | – |
| 1-10004 | Bank BCA | 150.000.000 | – | 18.000.000 | – | 168.000.000 | – |
| 1-10110 | Piutang Lainnya (Cash Advance) | 58.000.000 | – | 40.000.000 | 18.000.000 | 80.000.000 | – |
| 1-10300 | Persediaan | 35.000.000 | – | – | 500.000 | 34.500.000 | – |
| 1-20004 | Inventaris & Peralatan Kantor | 120.000.000 | – | 15.000.000 | – | 135.000.000 | – |
| 1-20104 | Akum. Peny. Inventaris & Peralatan Kantor | – | 32.500.000 | – | 2.500.000 | – | 35.000.000 |
| 2-10200 | Hutang Lainnya | – | 45.000.000 | 10.000.000 | – | – | 35.000.000 |
| 3-10000 | Ekuitas Saldo Awal | – | 500.000.000 | – | – | – | 500.000.000 |
| 3-10002 | Laba Ditahan | – | 95.000.000 | – | – | – | 95.000.000 |
| 4-10001 | Pend. IPL Ruang Apartemen - Town House | – | 50.000.000 | – | 40.000.000 | – | 90.000.000 |
| 4-30001 | Retur Penjualan | 2.000.000 | – | – | – | 2.000.000 | – |
| 5-10001 | Biaya Listrik - Termasuk Common Area | 12.000.000 | – | – | – | 12.000.000 | – |
| 5-10002 | Biaya Air PAM - Termasuk Common Area | 3.000.000 | – | – | – | 3.000.000 | – |
| 6-10002 | Lembur | 4.000.000 | – | – | – | 4.000.000 | – |
| 6-50002 | Biaya Peny. Inventaris & Peralatan Kantor | 2.500.000 | – | 2.500.000 | – | 5.000.000 | – |
| 6-60006 | Beban Kerusakan Persediaan | – | – | 500.000 | – | 500.000 | – |
| 7-10003 | Pendapatan Lainnya | – | – | – | 700.000 | – | 700.000 |
| 8-20003 | Beban Pajak Tangguhan | – | – | 2.000.000 | – | 2.000.000 | – |
| | **Total** | **722.500.000** | **722.500.000** | **88.700.000** | **88.700.000** | **755.700.000** | **755.700.000** |

Saldo akhir Oktober sama dengan saldo awal November untuk setiap akun.

### 6.3 Laba Rugi

**Oktober 2026**

| Pos | Jumlah |
|---|--:|
| Pendapatan usaha (4-10001 dikurangi retur 4-30001) | 48.000.000 |
| Harga pokok penjualan (5-10001, 5-10002) | 15.000.000 |
| **Laba kotor** | **33.000.000** |
| Beban operasional (6-10002, 6-50002, 6-60006) | 6.500.000 |
| **Laba operasional** | **26.500.000** |
| Pendapatan lain-lain (7-10003) | – |
| **Laba sebelum pajak** | **26.500.000** |
| Beban pajak penghasilan (8-20003) | – |
| **Laba bersih** | **26.500.000** |

**November 2026**

| Pos | Jumlah |
|---|--:|
| Pendapatan usaha (4-10001 dikurangi retur 4-30001) | 40.000.000 |
| Harga pokok penjualan (5-10001, 5-10002) | – |
| **Laba kotor** | **40.000.000** |
| Beban operasional (6-10002, 6-50002, 6-60006) | 3.000.000 |
| **Laba operasional** | **37.000.000** |
| Pendapatan lain-lain (7-10003) | 700.000 |
| **Laba sebelum pajak** | **37.700.000** |
| Beban pajak penghasilan (8-20003) | 2.000.000 |
| **Laba bersih** | **35.700.000** |

**Oktober–November 2026 (gabungan)**

| Pos | Jumlah |
|---|--:|
| Pendapatan usaha (4-10001 dikurangi retur 4-30001) | 88.000.000 |
| Harga pokok penjualan (5-10001, 5-10002) | 15.000.000 |
| **Laba kotor** | **73.000.000** |
| Beban operasional (6-10002, 6-50002, 6-60006) | 9.500.000 |
| **Laba operasional** | **63.500.000** |
| Pendapatan lain-lain (7-10003) | 700.000 |
| **Laba sebelum pajak** | **64.200.000** |
| Beban pajak penghasilan (8-20003) | 2.000.000 |
| **Laba bersih** | **62.200.000** |

### 6.4 Neraca per 30 November 2026

| Pos | Jumlah |
|---|--:|
| 1-10001 Kas Kecil Badan Pengelola | 16.000.000 |
| 1-10002 Kas Kecil Kasir | 5.000.000 |
| 1-10003 Bank Mandiri | 288.700.000 |
| 1-10004 Bank BCA | 168.000.000 |
| 1-10110 Piutang Lainnya (Cash Advance) | 80.000.000 |
| 1-10300 Persediaan | 34.500.000 |
| 1-20004 Inventaris & Peralatan Kantor | 135.000.000 |
| 1-20104 Akum. Peny. Inventaris & Peralatan Kantor | (35.000.000) |
| **Total aset** | **692.200.000** |
| 2-10150 Barang Diterima Belum Ditagih | – |
| 2-10200 Hutang Lainnya | 35.000.000 |
| **Total liabilitas** | **35.000.000** |
| 3-10000 Ekuitas Saldo Awal | 500.000.000 |
| 3-10002 Laba Ditahan | 95.000.000 |
| Laba tahun berjalan (Okt–Nov, belum ditutup) | 62.200.000 |
| **Total ekuitas** | **657.200.000** |
| **Total liabilitas + ekuitas** | **692.200.000** |

Aset = liabilitas + ekuitas = Rp 692.200.000.

## 7. Cek silang (semua harus terpenuhi)

| # | Pemeriksaan | Harapan |
|---|---|---|
| 1 | Neraca Saldo: total debit = total kredit untuk saldo awal, mutasi, saldo akhir | Selisih 0 (ketiganya) |
| 2 | Saldo akhir tiap akun di Neraca Saldo = Buku Besar akun itu = saldo di Daftar Akun | Sama |
| 3 | Total mutasi debit Neraca Saldo = total debit Jurnal Umum untuk rentang yang sama | Okt Rp 138.500.000; Nov Rp 88.700.000 |
| 4 | Laba bersih Laba Rugi (Okt–Nov) = "Laba Tahun Berjalan" di Neraca | Rp 62.200.000 |
| 5 | Total aset = total liabilitas + ekuitas di Neraca 30 Nov | Rp 692.200.000 |
| 6 | Saldo akhir Okt = saldo awal Nov, per akun | Sama |
| 7 | Tidak ada akun yang bersaldo di sisi berlawanan dari saldo normalnya, kecuali akun kontra (4-30001, 1-20104) | Tidak ada |
| 8 | Tidak ada jurnal di head account | 0 |
| 9 | Jumlah jurnal Neraca Saldo Okt / Nov (di luar jurnal saldo awal) | 11 / 8 |
| 10 | Ekspor PDF, Excel, CSV memuat angka yang sama dengan layar | Sama |

## 8. Cakupan dan batas

**Tercakup:** penjualan (faktur, pembayaran, retur), pembelian (penerimaan barang, tagihan, pembayaran), biaya dan pembayarannya, stok opname, aset tetap (perolehan dan penyusutan), jurnal umum, pendapatan lain-lain, pajak penghasilan, saldo awal.

**Belum tercakup (paket lanjutan, tiap paket dengan dokumen dan hasil harapannya sendiri):** pelepasan aset, retur pembelian, PPN, void dan reversal jurnal, kas kecil dan persetujuan, rekonsiliasi bank, penutupan periode (jurnal penutup), pembanding multi periode, laporan arus kas dan perubahan ekuitas.

## 9. Aturan perubahan

- Menambah atau mengubah transaksi: ubah tabel di bagian 5 **dan** hitung ulang bagian 6 dan 7 pada perubahan yang sama. Dokumen ini dibuat oleh skrip yang memeriksa keseimbangan tiap jurnal, saldo awal, dan persamaan akuntansi; angka jangan diedit tangan.
- Koreksi data uji lewat jurnal koreksi (bukan hapus), dengan nomor bukti dan alasan.
- Setiap jurnal buatan penguji di luar dokumen ini harus dicatat di bagian "Catatan penyimpangan" di bawah.

## Catatan penyimpangan

_Kosong._
