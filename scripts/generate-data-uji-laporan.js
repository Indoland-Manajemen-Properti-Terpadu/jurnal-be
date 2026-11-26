/* eslint-disable no-return-assign, no-nested-ternary */
// Writes docs/DATA_UJI_LAPORAN_KEUANGAN.md from the transactions below; throws when a journal, the opening balance, the trial balance or the balance sheet does not balance.
// Run: node scripts/generate-data-uji-laporan.js
const fs = require('fs');

const A = {
  '1-10001': ['Kas Kecil Badan Pengelola', 'KB', 'D'],
  '1-10002': ['Kas Kecil Kasir', 'KB', 'D'],
  '1-10003': ['Bank Mandiri', 'KB', 'D'],
  '1-10004': ['Bank BCA', 'KB', 'D'],
  '1-10110': ['Piutang Lainnya (Cash Advance)', 'AP', 'D'],
  '1-10300': ['Persediaan', 'PS', 'D'],
  '1-20004': ['Inventaris & Peralatan Kantor', 'AT', 'D'],
  '1-20104': ['Akum. Peny. Inventaris & Peralatan Kantor', 'DA', 'K'],
  '2-10150': ['Barang Diterima Belum Ditagih', 'KL', 'K'],
  '2-10200': ['Hutang Lainnya', 'HT', 'K'],
  '3-10000': ['Ekuitas Saldo Awal', 'EK', 'K'],
  '3-10002': ['Laba Ditahan', 'EK', 'K'],
  '4-10001': ['Pend. IPL Ruang Apartemen - Town House', 'PD', 'K'],
  '4-30001': ['Retur Penjualan', 'PD', 'D'],
  '5-10001': ['Biaya Listrik - Termasuk Common Area', 'HP', 'D'],
  '5-10002': ['Biaya Air PAM - Termasuk Common Area', 'HP', 'D'],
  '6-10002': ['Lembur', 'BO', 'D'],
  '6-50002': ['Biaya Peny. Inventaris & Peralatan Kantor', 'BO', 'D'],
  '6-60006': ['Beban Kerusakan Persediaan', 'BO', 'D'],
  '7-10003': ['Pendapatan Lainnya', 'PL', 'K'],
  '8-20003': ['Beban Pajak Tangguhan', 'PJ', 'D'],
};
const opening = [
  ['1-10001', 20e6],
  ['1-10002', 5e6],
  ['1-10003', 300e6],
  ['1-10004', 150e6],
  ['1-10110', 40e6],
  ['1-10300', 25e6],
  ['1-20004', 120e6],
  ['1-20104', -30e6],
  ['2-10200', -35e6],
  ['3-10000', -500e6],
  ['3-10002', -95e6],
]; // signed D-K
// [no, tanggal, bukti, menu, uraian, [[akun, D-K]]]
const T = [
  [
    'T01',
    '2026-10-03',
    'INV/2026/10/001',
    'Penjualan > Faktur',
    'Iuran IPL Oktober tenant A',
    [
      ['1-10110', 30e6],
      ['4-10001', -30e6],
    ],
  ],
  [
    'T02',
    '2026-10-05',
    'INV/2026/10/002',
    'Penjualan > Faktur',
    'Iuran IPL Oktober tenant B',
    [
      ['1-10110', 20e6],
      ['4-10001', -20e6],
    ],
  ],
  [
    'T03',
    '2026-10-10',
    'PAY/2026/10/001',
    'Penjualan > Pembayaran',
    'Tenant A melunasi INV/2026/10/001 ke Bank Mandiri',
    [
      ['1-10003', 30e6],
      ['1-10110', -30e6],
    ],
  ],
  [
    'T04',
    '2026-10-12',
    'GR/2026/10/001',
    'Pembelian > Penerimaan barang',
    'Terima suku cadang dari vendor (belum ditagih)',
    [
      ['1-10300', 10e6],
      ['2-10150', -10e6],
    ],
  ],
  [
    'T05',
    '2026-10-14',
    'BILL/2026/10/001',
    'Pembelian > Tagihan vendor',
    'Vendor menagih GR/2026/10/001',
    [
      ['2-10150', 10e6],
      ['2-10200', -10e6],
    ],
  ],
  [
    'T06',
    '2026-10-15',
    'EXP/2026/10/001',
    'Biaya',
    'Tagihan listrik PLN Oktober',
    [
      ['5-10001', 12e6],
      ['2-10200', -12e6],
    ],
  ],
  [
    'T07',
    '2026-10-18',
    'EXP/2026/10/002',
    'Biaya',
    'Tagihan air PAM Oktober',
    [
      ['5-10002', 3e6],
      ['2-10200', -3e6],
    ],
  ],
  [
    'T08',
    '2026-10-20',
    'PAYEXP/2026/10/001',
    'Biaya > Pembayaran',
    'Bayar tagihan listrik dan air dari Bank Mandiri',
    [
      ['2-10200', 15e6],
      ['1-10003', -15e6],
    ],
  ],
  [
    'T09',
    '2026-10-25',
    'RTR/2026/10/001',
    'Penjualan > Retur',
    'Retur sebagian INV/2026/10/002 (tenant B)',
    [
      ['4-30001', 2e6],
      ['1-10110', -2e6],
    ],
  ],
  [
    'T10',
    '2026-10-31',
    'JU/2026/10/001',
    'Jurnal Umum',
    'Penyusutan inventaris Oktober (120 jt / 48 bulan)',
    [
      ['6-50002', 2.5e6],
      ['1-20104', -2.5e6],
    ],
  ],
  [
    'T11',
    '2026-10-31',
    'JU/2026/10/002',
    'Jurnal Umum',
    'Lembur petugas Oktober dari kas kecil',
    [
      ['6-10002', 4e6],
      ['1-10001', -4e6],
    ],
  ],
  [
    'T12',
    '2026-11-02',
    'INV/2026/11/001',
    'Penjualan > Faktur',
    'Iuran IPL November tenant A',
    [
      ['1-10110', 40e6],
      ['4-10001', -40e6],
    ],
  ],
  [
    'T13',
    '2026-11-08',
    'PAY/2026/11/001',
    'Penjualan > Pembayaran',
    'Tenant B melunasi sisa INV/2026/10/002 (20 jt - retur 2 jt) ke Bank BCA',
    [
      ['1-10004', 18e6],
      ['1-10110', -18e6],
    ],
  ],
  [
    'T14',
    '2026-11-12',
    'SO/2026/11/001',
    'Gudang > Stok opname',
    'Suku cadang rusak (selisih opname)',
    [
      ['6-60006', 0.5e6],
      ['1-10300', -0.5e6],
    ],
  ],
  [
    'T15',
    '2026-11-15',
    'PAYBILL/2026/11/001',
    'Pembelian > Pembayaran tagihan',
    'Bayar BILL/2026/10/001 dari Bank Mandiri',
    [
      ['2-10200', 10e6],
      ['1-10003', -10e6],
    ],
  ],
  [
    'T16',
    '2026-11-24',
    'AST/2026/11/001',
    'Aset > Perolehan',
    'Beli laptop Rp 15 jt dari Bank Mandiri (penyusutan mulai Desember)',
    [
      ['1-20004', 15e6],
      ['1-10003', -15e6],
    ],
  ],
  [
    'T17',
    '2026-11-27',
    'JU/2026/11/001',
    'Jurnal Umum',
    'Bunga jasa giro Bank Mandiri November',
    [
      ['1-10003', 0.7e6],
      ['7-10003', -0.7e6],
    ],
  ],
  [
    'T18',
    '2026-11-28',
    'JU/2026/11/002',
    'Jurnal Umum',
    'Setor pajak penghasilan dari Bank Mandiri',
    [
      ['8-20003', 2e6],
      ['1-10003', -2e6],
    ],
  ],
  [
    'T19',
    '2026-11-30',
    'JU/2026/11/003',
    'Jurnal Umum',
    'Penyusutan inventaris November (120 jt / 48 bulan)',
    [
      ['6-50002', 2.5e6],
      ['1-20104', -2.5e6],
    ],
  ],
];
const sum = (list) => list.reduce((s, x) => s + x, 0);
T.forEach((t) => {
  if (Math.abs(sum(t[5].map((l) => l[1]))) > 1e-6) throw new Error(`unbalanced ${t[0]}`);
});
if (sum(opening.map((o) => o[1]))) throw new Error('opening unbalanced');
const rp = (n) => {
  const v = Math.round(n);
  const s = Math.abs(v).toLocaleString('id-ID');
  return v === 0 ? '–' : v < 0 ? `(${s})` : s;
};
const side = (n) => (n > 0 ? [n, 0] : [0, -n]);
const inRange = (t, from, to) => t[1] >= from && t[1] <= to;
const bal = (from, to, withOpening) => {
  // net per account
  const m = {};
  if (withOpening) opening.forEach(([a, v]) => (m[a] = (m[a] || 0) + v));
  T.filter((t) => t[1] >= from && t[1] <= to).forEach((t) => t[5].forEach(([a, v]) => (m[a] = (m[a] || 0) + v)));
  return m;
};
const net = (m, a) => m[a] || 0;
const pl = (from, to) => {
  const m = bal(from, to, false);
  const g = (accs) => -sum(accs.map((a) => net(m, a)));
  const rev = g(['4-10001', '4-30001']);
  const cogs = -g(['5-10001', '5-10002']);
  const opex = -g(['6-10002', '6-50002', '6-60006']);
  const oth = g(['7-10003']);
  const tax = -g(['8-20003']);
  return {
    rev,
    cogs,
    gross: rev - cogs,
    opex,
    op: rev - cogs - opex,
    oth,
    pbt: rev - cogs - opex + oth,
    tax,
    np: rev - cogs - opex + oth - tax,
    m,
  };
};
const tbRows = (from, to) => {
  // opening for balance sheet = all before from; P&L = since Jan 1 (no earlier-year P&L here: opening laba ditahan already holds it)
  const mo = {};
  opening.forEach(([a, v]) => (mo[a] = v));
  T.filter((t) => t[1] < from).forEach((t) => t[5].forEach(([a, v]) => (mo[a] = (mo[a] || 0) + v)));
  const mv = {};
  T.filter((t) => inRange(t, from, to)).forEach((t) =>
    t[5].forEach(([a, v]) => {
      mv[a] = mv[a] || [0, 0];
      if (v > 0) mv[a][0] += v;
      else mv[a][1] -= v;
    })
  );
  return Object.keys(A)
    .sort()
    .map((a) => {
      const o = mo[a] || 0;
      const [d, k] = mv[a] || [0, 0];
      const c = o + d - k;
      return { a, o, d, k, c };
    })
    .filter((r) => r.o || r.d || r.k || r.c);
};
const tbMd = (from, to) => {
  const rows = tbRows(from, to);
  const t = [0, 0, 0, 0, 0, 0];
  const lines = rows.map((r) => {
    const [od, ok] = side(r.o);
    const [cd, ck] = side(r.c);
    [od, ok, r.d, r.k, cd, ck].forEach((v, i) => (t[i] += v));
    return `| ${r.a} | ${A[r.a][0]} | ${rp(od)} | ${rp(ok)} | ${rp(r.d)} | ${rp(r.k)} | ${rp(cd)} | ${rp(ck)} |`;
  });
  lines.push(
    `| | **Total** | **${rp(t[0])}** | **${rp(t[1])}** | **${rp(t[2])}** | **${rp(t[3])}** | **${rp(t[4])}** | **${rp(
      t[5]
    )}** |`
  );
  if (t[0] !== t[1] || t[2] !== t[3] || t[4] !== t[5]) throw new Error('TB unbalanced');
  return {
    md: `| Kode | Akun | Awal D | Awal K | Mutasi D | Mutasi K | Akhir D | Akhir K |\n|---|---|--:|--:|--:|--:|--:|--:|\n${lines.join(
      '\n'
    )}`,
    t,
  };
};
const plMd = (p) =>
  `| Pos | Jumlah |\n|---|--:|\n| Pendapatan usaha (4-10001 dikurangi retur 4-30001) | ${rp(
    p.rev
  )} |\n| Harga pokok penjualan (5-10001, 5-10002) | ${rp(p.cogs)} |\n| **Laba kotor** | **${rp(
    p.gross
  )}** |\n| Beban operasional (6-10002, 6-50002, 6-60006) | ${rp(p.opex)} |\n| **Laba operasional** | **${rp(
    p.op
  )}** |\n| Pendapatan lain-lain (7-10003) | ${rp(p.oth)} |\n| **Laba sebelum pajak** | **${rp(
    p.pbt
  )}** |\n| Beban pajak penghasilan (8-20003) | ${rp(p.tax)} |\n| **Laba bersih** | **${rp(p.np)}** |`;
const pOkt = pl('2026-10-01', '2026-10-31');
const pNov = pl('2026-11-01', '2026-11-30');
const pAll = pl('2026-10-01', '2026-11-30');
const tbOkt = tbMd('2026-10-01', '2026-10-31');
const tbNov = tbMd('2026-11-01', '2026-11-30');
// Neraca 30 Nov
const end = tbRows('2026-12-01', '2026-12-01');
const c = Object.fromEntries(end.map((r) => [r.a, r.c]));
const asetLancar = ['1-10001', '1-10002', '1-10003', '1-10004', '1-10110', '1-10300'].map((a) => [a, c[a] || 0]);
const aset = sum(asetLancar.map((x) => x[1])) + c['1-20004'] + c['1-20104'];
const liab = -(c['2-10150'] || 0) - (c['2-10200'] || 0);
const eq = -c['3-10000'] - c['3-10002'] + pAll.np; // laba berjalan Okt-Nov: Laba Ditahan 95jt already contains earlier years
if (Math.round(aset) !== Math.round(liab + eq)) throw new Error(`neraca ${aset} vs ${liab + eq}`);
const kasBank = ['1-10001', '1-10002', '1-10003', '1-10004'].map((a) => [a, c[a]]);
const journalCount = T.length;
const m = { okt: T.filter((t) => t[1] <= '2026-10-31'), nov: T.filter((t) => t[1] > '2026-10-31') };
const mut = (list) => sum(list.map((t) => sum(t[5].filter((l) => l[1] > 0).map((l) => l[1]))));
const out = `# Data Uji Laporan Keuangan: PT Contoh Pengelola Properti, Oktober–November 2026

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
${Object.entries(A)
  .map(
    ([k, v]) =>
      `| ${k} | ${v[0]} | ${
        v[1] === 'KB'
          ? 'Kas & Bank'
          : v[1] === 'AP'
          ? 'Akun Piutang'
          : v[1] === 'PS'
          ? 'Persediaan'
          : v[1] === 'AT'
          ? 'Aktiva Tetap'
          : v[1] === 'DA'
          ? 'Depresiasi & Amortisasi'
          : v[1] === 'KL'
          ? 'Kewajiban Lancar Lainnya'
          : v[1] === 'HT'
          ? 'Akun Hutang'
          : v[1] === 'EK'
          ? 'Ekuitas'
          : v[1] === 'PD'
          ? 'Pendapatan'
          : v[1] === 'HP'
          ? 'Harga Pokok Penjualan'
          : v[1] === 'BO'
          ? 'Beban'
          : v[1] === 'PL'
          ? 'Pendapatan Lainnya'
          : 'Beban Lainnya'
      } | ${v[2] === 'D' ? 'Debit' : 'Kredit'} |`
  )
  .join('\n')}

Pemetaan akun default yang dipakai modul: pendapatan penjualan 4-10001, retur penjualan 4-30001, piutang 1-10110, hutang 2-10200, barang diterima belum ditagih 2-10150, persediaan 1-10300.

## 4. Saldo awal (30 September 2026)

Bukti: Neraca per 30 September 2026 (dokumen BA-SALDO-AWAL-2026-09, ditandatangani pimpinan keuangan). Dicatat sebagai jurnal saldo awal tanggal 30 September 2026.

| Kode | Akun | Debit | Kredit | Sumber bukti |
|---|---|--:|--:|---|
${opening
  .map(
    ([a, v]) =>
      `| ${a} | ${A[a][0]} | ${rp(Math.max(v, 0))} | ${rp(Math.max(-v, 0))} | ${
        {
          '1-10001': 'Berita acara kas kecil',
          '1-10002': 'Berita acara kas kecil',
          '1-10003': 'Rekening koran Mandiri',
          '1-10004': 'Rekening koran BCA',
          '1-10110': 'Rincian piutang (usia faktur)',
          '1-10300': 'Stok opname 30 Sep',
          '1-20004': 'Daftar aset tetap',
          '1-20104': 'Daftar aset tetap (12 bulan x 2,5 jt)',
          '2-10200': 'Rincian hutang vendor',
          '3-10000': 'Akta modal disetor',
          '3-10002': 'Laporan laba ditahan tahun lalu',
        }[a]
      } |`
  )
  .join('\n')}
| | **Total** | **${rp(sum(opening.map((o) => Math.max(o[1], 0))))}** | **${rp(
  sum(opening.map((o) => Math.max(-o[1], 0)))
)}** | Seimbang |

Catatan: aset tetap Rp 120.000.000 disusutkan 48 bulan (garis lurus, tanpa nilai sisa) = Rp 2.500.000 per bulan; akumulasi 12 bulan = Rp 30.000.000.

## 5. Transaksi (${journalCount} jurnal)

Urutan memasukkan: sesuai tanggal. Semua jurnal ACTIVE, tidak ada yang di-void.

| No | Tanggal | Bukti | Menu | Uraian | Jurnal (D = debit, K = kredit) |
|---|---|---|---|---|---|
${T.map(
  (t) =>
    `| ${t[0]} | ${t[1]} | ${t[2]} | ${t[3]} | ${t[4]} | ${t[5]
      .map(([a, v]) => `${v > 0 ? 'D' : 'K'} ${a} ${rp(Math.abs(v))}`)
      .join('<br>')} |`
).join('\n')}

Total debit jurnal transaksi Oktober: Rp ${rp(mut(m.okt))} (${m.okt.length} jurnal); November: Rp ${rp(mut(m.nov))} (${
  m.nov.length
} jurnal). Kedua angka ini harus sama dengan total mutasi debit di Neraca Saldo.

## 6. Hasil yang diharapkan

### 6.1 Neraca Saldo Oktober (1–31 Okt 2026)

${tbOkt.md}

### 6.2 Neraca Saldo November (1–30 Nov 2026)

${tbNov.md}

Saldo akhir Oktober sama dengan saldo awal November untuk setiap akun.

### 6.3 Laba Rugi

**Oktober 2026**

${plMd(pOkt)}

**November 2026**

${plMd(pNov)}

**Oktober–November 2026 (gabungan)**

${plMd(pAll)}

### 6.4 Neraca per 30 November 2026

| Pos | Jumlah |
|---|--:|
${asetLancar.map(([a, v]) => `| ${a} ${A[a][0]} | ${rp(v)} |`).join('\n')}
| 1-20004 ${A['1-20004'][0]} | ${rp(c['1-20004'])} |
| 1-20104 ${A['1-20104'][0]} | ${rp(c['1-20104'])} |
| **Total aset** | **${rp(aset)}** |
| 2-10150 ${A['2-10150'][0]} | ${rp(-(c['2-10150'] || 0))} |
| 2-10200 ${A['2-10200'][0]} | ${rp(-(c['2-10200'] || 0))} |
| **Total liabilitas** | **${rp(liab)}** |
| 3-10000 ${A['3-10000'][0]} | ${rp(-c['3-10000'])} |
| 3-10002 ${A['3-10002'][0]} | ${rp(-c['3-10002'])} |
| Laba tahun berjalan (Okt–Nov, belum ditutup) | ${rp(pAll.np)} |
| **Total ekuitas** | **${rp(eq)}** |
| **Total liabilitas + ekuitas** | **${rp(liab + eq)}** |

Aset = liabilitas + ekuitas = Rp ${rp(aset)}.

## 7. Cek silang (semua harus terpenuhi)

| # | Pemeriksaan | Harapan |
|---|---|---|
| 1 | Neraca Saldo: total debit = total kredit untuk saldo awal, mutasi, saldo akhir | Selisih 0 (ketiganya) |
| 2 | Saldo akhir tiap akun di Neraca Saldo = Buku Besar akun itu = saldo di Daftar Akun | Sama |
| 3 | Total mutasi debit Neraca Saldo = total debit Jurnal Umum untuk rentang yang sama | Okt Rp ${rp(
  mut(m.okt)
)}; Nov Rp ${rp(mut(m.nov))} |
| 4 | Laba bersih Laba Rugi (Okt–Nov) = "Laba Tahun Berjalan" di Neraca | Rp ${rp(pAll.np)} |
| 5 | Total aset = total liabilitas + ekuitas di Neraca 30 Nov | Rp ${rp(aset)} |
| 6 | Saldo akhir Okt = saldo awal Nov, per akun | Sama |
| 7 | Tidak ada akun yang bersaldo di sisi berlawanan dari saldo normalnya, kecuali akun kontra (4-30001, 1-20104) | Tidak ada |
| 8 | Tidak ada jurnal di head account | 0 |
| 9 | Jumlah jurnal Neraca Saldo Okt / Nov (di luar jurnal saldo awal) | ${m.okt.length} / ${m.nov.length} |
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
`;
fs.writeFileSync(require('path').join(__dirname, '../docs/DATA_UJI_LAPORAN_KEUANGAN.md'), out);

console.log('ok', {
  pOkt: pOkt.np,
  pNov: pNov.np,
  pAll: pAll.np,
  aset,
  liab,
  eq,
  okt: mut(m.okt),
  nov: mut(m.nov),
  kasBank,
});
