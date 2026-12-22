const { createTemplateWorkbook } = require('../productImport/productImport.template');
const { eligibleAccounts, labelOf, idOf } = require('./openingBalance.importRules');

const OPENING_IMPORT = {
  title: 'SALDO AWAL',
  sheet: 'Template Saldo Awal',
  columns: [
    {
      key: 'accountNumber',
      title: 'Nomor Akun',
      group: 'AKUN',
      width: 56,
      required: true,
      aliases: ['Account Number', 'account'],
      ref: { sheet: 'Referensi Akun', label: 'Akun' },
      rule: 'Sudah terisi semua akun yang bisa punya saldo awal. Nomor akun saja atau nomor · nama diterima. Satu akun hanya boleh muncul sekali.',
    },
    {
      key: 'debit',
      title: 'Debit',
      group: 'SALDO AWAL',
      width: 24,
      type: 'money',
      requiredHeader: true,
      rule: 'Isi Debit atau Kredit saja, angka tanpa Rp dan pemisah ribuan. Maksimal 2 angka desimal, gunakan titik. Kosong berarti nol.',
    },
    {
      key: 'credit',
      title: 'Kredit',
      group: 'SALDO AWAL',
      width: 24,
      type: 'money',
      requiredHeader: true,
      rule: 'Isi Debit atau Kredit saja. Hutang, modal, dan akumulasi penyusutan biasanya di sisi kredit. Maksimal 2 angka desimal, gunakan titik.',
    },
  ],
};

/** PRO-188 workbook, prefilled from the current editor or stored opening snapshot; never from ledger movement balances. */
const createOpeningTemplate = (accounts, balances, precision) => {
  const eligible = eligibleAccounts(accounts);
  const values = new Map(balances.map((balance) => [String(balance.account), balance]));
  const definition = {
    ...OPENING_IMPORT,
    columns: OPENING_IMPORT.columns.map((column, index) => (index ? column : { ...column, options: eligible.map(labelOf) })),
    intro:
      'Isi Debit atau Kredit untuk akun yang punya saldo. Akun yang dikosongkan dianggap Rp 0. Tanggal konversi diatur di halaman Saldo Awal.',
    prefill: eligible.map((account) => [
      labelOf(account),
      values.get(idOf(account))?.debit || '',
      values.get(idOf(account))?.credit || '',
    ]),
    howTo:
      'Template sudah berisi semua akun beserta saldo yang sedang tampil di halaman. Ubah angkanya saja mulai baris 6. Gunakan nilai, bukan rumus. Contoh di bawah tidak ikut diimpor.',
    result:
      'Angka di file menggantikan seluruh isian halaman, termasuk menolkan akun yang kosong atau tidak ada di file. Pembukuan baru berubah setelah Publikasikan. File yang sama aman diunggah ulang.',
    referenceNote:
      'Referensi Akun berisi akun site aktif yang bisa diisi saldo awal. Akun induk dan akun arsip tidak ikut. Tanggal konversi tetap diatur pada halaman.',
    notes: [
      [
        'Selisih',
        'Total Debit dan Kredit boleh belum sama. Selisih dicatat ke 3-10000 Ekuitas Saldo Awal saat dipublikasikan.',
        '—',
      ],
      [
        'Aset tetap dan stok',
        'Saldo yang sudah dicatat di menu Aset Tetap atau Gudang tidak perlu diisi lagi di sini.',
        '—',
      ],
    ],
    examples: eligible
      .slice(0, 2)
      .map((account, index) => [
        labelOf(account),
        index ? 'Kredit 5000000' : 'Debit 5000000',
        'Contoh saja, ganti sesuai data Anda',
      ]),
  };
  return createTemplateWorkbook(definition, {}, precision);
};
module.exports = { OPENING_IMPORT, createOpeningTemplate };
