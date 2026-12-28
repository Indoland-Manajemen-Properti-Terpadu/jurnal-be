const { createTemplateWorkbook } = require('../productImport/productImport.template');
const {
  MONTHS,
  MONTH_KEYS,
  RARELY_BUDGETED,
  idOf,
  labelOf,
  eligibleAccounts,
  sectionName,
} = require('./budget.importRules');

const BUDGET_IMPORT = {
  title: 'ANGGARAN',
  sheet: 'Template Anggaran',
  rejectAllFormulas: true,
  columns: [
    {
      key: 'account',
      title: 'Akun',
      group: 'AKUN',
      width: 50,
      required: true,
      ref: { sheet: 'Referensi Akun', label: 'Akun' },
      rule: 'Sudah terisi akun laba rugi yang biasa dianggarkan. Akun lain bisa dipilih dari Referensi Akun. Kode akun saja juga diterima. Satu akun hanya boleh diisi sekali.',
    },
    ...MONTHS.map((title, index) => ({
      key: MONTH_KEYS[index],
      title,
      group: 'ANGGARAN PER BULAN',
      width: 18,
      type: 'money',
      rule: 'Angka tanpa Rp dan pemisah ribuan, dibulatkan ke rupiah. Beban juga positif. Jika ada bulan yang diisi, bulan kosong menjadi nol.',
    })),
    {
      key: 'annual',
      title: 'Setahun',
      group: 'ATAU SETAHUN',
      width: 20,
      type: 'money',
      rule: 'Isi ini saja untuk dibagi rata ke 12 bulan. Sisa pembagian ditaruh di Desember. Jika bulan juga diisi, totalnya harus sama.',
    },
  ],
};

/** Styled Indonesian workbook matching the PRO-203 prototype, populated from the unsaved editor. */
const createBudgetTemplate = (accounts, lines, year, precision) => {
  const eligible = eligibleAccounts(accounts);
  const values = new Map();
  lines.forEach((line) => {
    const key = String(line.account);
    if (!values.has(key)) values.set(key, Array(12).fill(0));
    values.get(key)[line.month - 1] = line.amount;
  });
  const listed = eligible.filter((account) => values.has(idOf(account)) || !RARELY_BUDGETED.has(account.accountNumber));
  const workbook = createTemplateWorkbook(
    {
      ...BUDGET_IMPORT,
      title: `ANGGARAN ${year}`,
      columns: BUDGET_IMPORT.columns.map((column, index) =>
        index ? column : { ...column, options: eligible.map(labelOf) }
      ),
      intro: 'Isi kolom bulan, atau kolom Setahun saja untuk dibagi rata. Akun yang tidak dianggarkan dibiarkan kosong.',
      prefill: listed.map((account) => [labelOf(account), ...(values.get(idOf(account)) || Array(12).fill('')), '']),
      howTo:
        'Template Anggaran sudah berisi daftar akun beserta angka yang sedang tampil di halaman. Ubah angkanya mulai baris 6. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimpor.',
      result:
        'Angka menggantikan isian akun yang sama di halaman. Akun yang seluruh angkanya kosong atau tidak ada di file tidak berubah. Anggaran baru tersimpan setelah Simpan draf atau Ajukan persetujuan. File yang sama aman diunggah ulang.',
      referenceNote:
        'Referensi Akun berisi semua akun laba rugi aktif yang dapat diposting, urut seperti Laba Rugi. Akun retur dan selisih tetap tersedia di sini.',
      notes: [['Menghapus akun', 'Hapus akun di halaman anggaran, bukan dengan mengosongkan barisnya di file.', '—']],
      examples: [
        ['Angka berbeda tiap bulan', 'Januari 10000000 | Februari 12000000', 'Setahun dikosongkan'],
        ['Angka sama tiap bulan', 'Setahun 120000001', 'Januari–November 10000000; Desember 10000001'],
      ],
    },
    {},
    precision
  );
  const reference = workbook.getWorksheet('Referensi Akun');
  reference.getColumn(2).width = 30;
  reference.getCell('B1').value = 'Kelompok';
  reference.getCell('B1').style = reference.getCell('A1').style;
  eligible.forEach((account, index) => {
    const cell = reference.getCell(index + 2, 2);
    cell.value = sectionName(account);
    cell.style = reference.getCell(index + 2, 1).style;
  });
  reference.autoFilter = 'A1:B1';
  // A bare account code is valid as well as the dropdown label; server validation remains authoritative.
  workbook.getWorksheet(BUDGET_IMPORT.sheet).dataValidations.add('A6:A5005', {
    type: 'list',
    allowBlank: true,
    formulae: ['ImportOptions1'],
    showErrorMessage: false,
  });
  return workbook;
};
module.exports = { BUDGET_IMPORT, createBudgetTemplate };
