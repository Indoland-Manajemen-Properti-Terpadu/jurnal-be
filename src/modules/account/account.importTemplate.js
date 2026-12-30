/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { MAX_ACCOUNT_DEPTH } = require('./account.hierarchy');
const { categoryImportLabel } = require('./account.numbering');
const { MAX_ACCOUNT_NAME_LENGTH } = require('./account.constant');

const HEADER_ROW = 5;
const SHEET_NAME = 'Template Akun';
const MAX_IMPORT_ROWS = 5000;
const COLUMNS = [
  { title: 'Kategori', required: true, width: 40 },
  { title: 'Nomor Akun', required: true, width: 24 },
  { title: 'Nama Akun', required: true, width: 40 },
  { title: 'Akun Kontra (Ya/Tidak)', width: 23 },
  { title: 'Pajak Default', width: 30 },
  { title: 'Keterangan', width: 40 },
  { title: 'Nomor Akun Induk', width: 26 },
];
const fill = (color) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: color } });
const border = (color) =>
  Object.fromEntries(['top', 'bottom', 'left', 'right'].map((side) => [side, { style: 'thin', color: { argb: color } }]));
const styleCell = (cell, header, color = 'FFFFFFFF') => {
  cell.font = { name: 'Calibri', size: 10, bold: header, color: { argb: header ? 'FFFFFFFF' : 'FF0F172A' } };
  cell.fill = fill(color);
  cell.border = border('FFE2E8F0');
  cell.alignment = { vertical: 'middle', wrapText: true };
};

/** Generate a blank COA template with the same layout and styling as the journal import template. */
const createTemplateWorkbook = (categories = [], taxes = [], referenceAccounts = []) => {
  // Accounts built by older callers carry no flag: treat them as eligible parents.
  const headAccounts = referenceAccounts.filter((account) => account.canBeHead !== false);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  sheet.columns = COLUMNS.map((column) => ({ width: column.width }));
  sheet.mergeCells('A1:G1');
  sheet.getCell('A1').value = 'PROAPPS — TEMPLATE IMPOR AKUN';
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  sheet.getCell('A1').alignment = { vertical: 'middle' };
  sheet.getRow(1).height = 26;
  sheet.mergeCells('A2:G2');
  sheet.getCell('A2').value =
    'Isi mulai baris 6. Kolom (*) wajib. Pilih Kategori dan Pajak Default dari daftar. Satu baris = satu akun baru. Saldo awal diisi melalui menu Saldo Awal.';
  sheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sheet.getCell('A2').alignment = { vertical: 'middle', wrapText: true };
  sheet.getRow(2).height = 30;
  [
    { from: 1, to: 3, title: 'LANGKAH 1: KATEGORI & AKUN', color: 'FF002B7F' },
    { from: 4, to: 5, title: 'LANGKAH 2: KONTRA & PAJAK', color: 'FF0284C7' },
    { from: 6, to: 7, title: 'LANGKAH 3: CATATAN & HIERARKI', color: 'FF002B7F' },
  ].forEach((group) => {
    sheet.mergeCells(4, group.from, 4, group.to);
    sheet.getCell(4, group.from).value = group.title;
    for (let col = group.from; col <= group.to; col += 1) {
      [4, HEADER_ROW].forEach((row) => {
        const cell = sheet.getCell(row, col);
        styleCell(cell, true, group.color);
        cell.font.size = row === 4 ? 11 : 10;
        cell.alignment.horizontal = 'center';
      });
    }
  });
  sheet.getRow(4).height = 24;
  sheet.getRow(HEADER_ROW).height = 32;
  COLUMNS.forEach((column, index) => {
    sheet.getCell(HEADER_ROW, index + 1).value = column.title + (column.required ? ' *' : '');
  });
  for (let row = 6; row <= 105; row += 1) {
    sheet.getRow(row).height = 24;
    COLUMNS.forEach((column, index) => {
      const cell = sheet.getCell(row, index + 1);
      styleCell(cell, false, row % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.numFmt = '@';
    });
  }
  // Named ranges allow dropdowns to refer to another worksheet in Excel. Cover every supported import row.
  workbook.definedNames.add(`'Panduan Pengisian'!$E$4:$E$${Math.max(4, categories.length + 3)}`, 'AccountCategories');
  workbook.definedNames.add(`'Panduan Pengisian'!$F$4:$F$${Math.max(4, taxes.length + 3)}`, 'AccountTaxes');
  workbook.definedNames.add(`'Referensi Akun'!$G$2:$G$${Math.max(2, headAccounts.length + 1)}`, 'ImportHeadAccounts');
  [
    { column: 'A', formula: 'AccountCategories', allowBlank: false, error: 'Pilih nama kategori dari daftar Kategori.' },
    { column: 'D', formula: '"Ya,Tidak"', allowBlank: true, error: 'Pilih Ya atau Tidak.' },
    {
      column: 'E',
      formula: 'AccountTaxes',
      allowBlank: true,
      error: 'Pilih pajak dari daftar Pajak Default atau kosongkan. Pilihan berasal dari Pengaturan > Pajak pada site ini.',
    },
    {
      column: 'G',
      formula: 'ImportHeadAccounts',
      allowBlank: true,
      errorStyle: 'warning',
      errorTitle: 'Periksa akun induk',
      error:
        'Pilih nomor yang bertanda "Ya" pada kolom Bisa Jadi Induk di Referensi Akun, atau isi nomor akun induk baru pada baris lain di file. Kategori harus sama.',
    },
  ].forEach(({ column, formula, allowBlank, error, errorStyle = 'stop', errorTitle = 'Pilihan tidak valid' }) => {
    sheet.dataValidations.add(`${column}6:${column}${HEADER_ROW + MAX_IMPORT_ROWS}`, {
      type: 'list',
      allowBlank,
      formulae: [formula],
      showErrorMessage: true,
      errorStyle,
      errorTitle,
      error,
    });
  });
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW, topLeftCell: 'B6' }];
  sheet.autoFilter = 'A5:G5';

  const guide = workbook.addWorksheet('Panduan Pengisian', { properties: { tabColor: { argb: 'FF0284C7' } } });
  guide.columns = [{ width: 27 }, { width: 96 }, { width: 35 }];
  guide.mergeCells('A1:C1');
  guide.getCell('A1').value = 'PROAPPS — PANDUAN PILIHAN & VALIDASI AKUN';
  guide.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(1).height = 26;
  const guideRows = [
    ['Nama Kolom', 'Aturan Pengisian', 'Contoh Nilai'],
    [
      'Kategori',
      'Wajib. Pilih kategori dari daftar. Angka di depan nama kategori menunjukkan awalan nomor akun, misalnya 1-XXXX untuk akun berawalan 1.',
      '1-XXXX Kas & Bank',
    ],
    [
      'Nomor Akun',
      'Wajib. Format X-XXXXX (contoh 1-19001) atau kode angka lama 4-50 digit, tanpa spasi. Unik pada site dan file. Awalan harus sesuai angka pada pilihan Kategori.',
      '1-19001',
    ],
    [
      'Nama Akun',
      `Wajib. Maksimal ${MAX_ACCOUNT_NAME_LENGTH} karakter. Unik pada site dan file (huruf besar/kecil dianggap sama).`,
      'Kas Proyek',
    ],
    [
      'Akun Kontra',
      'Opsional. Ya/Tidak; kosong berarti Tidak. Akun kontra memiliki saldo normal berlawanan dengan kategori.',
      'Tidak',
    ],
    [
      'Pajak Default',
      'Opsional. Pilih nama pajak dari daftar Pajak Default, sesuai Pengaturan > Pajak pada site. Kosongkan jika tanpa pajak. Akun induk tidak boleh memiliki pajak default.',
      taxes.length ? taxes[0].name : 'Kosong (belum ada pajak pada site)',
    ],
    ['Keterangan', 'Opsional. Keterangan akun.', 'Kas operasional proyek'],
    [
      'Nomor Akun Induk',
      `Opsional. Pilih nomor induk dari daftar. Referensi Akun memuat semua akun aktif pada site sebagai acuan; hanya akun bertanda "Ya" pada kolom Bisa Jadi Induk yang muncul di daftar. Nomor induk baru pada baris lain di file juga boleh diisi. Harus satu kategori. Induk tidak boleh diarsip, sudah diposting, atau sedang dipakai pengaturan/dokumen. Maksimal ${MAX_ACCOUNT_DEPTH} level tanpa siklus.`,
      '1-19000',
    ],
    ['Saldo awal', 'Saldo awal tidak diimpor di sini. Gunakan menu Saldo Awal.', ''],
    [
      'CSV',
      'CSV UTF-8 juga diterima, dengan pemisah koma atau titik koma. Gunakan judul kolom yang sama pada baris pertama. Pilih file asli yang sama saat pratinjau dan simpan. Seluruh baris harus valid.',
      'Kategori,Nomor Akun,Nama Akun',
    ],
    [
      'Cara mengisi',
      'Lembar Template Akun sengaja kosong. Isi mulai baris 6. Salin format baris jika memerlukan lebih dari 100 baris. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimpor.',
      '',
    ],
    [
      'Hasil impor',
      `Maksimal ${MAX_IMPORT_ROWS} baris data. Periksa pratinjau sebelum menekan Simpan Akun. Semua akun disimpan sekaligus; jika satu baris gagal, tidak ada akun tersimpan. Jangan unggah ulang file yang sudah berhasil.`,
      '',
    ],
    [
      'File lama',
      'Template lama tetap diterima dengan nama kategori tanpa awalan, atau kode pada kolom Kode Kategori / Category ID (termasuk ekspor akun). Judul kolom bahasa Inggris tetap diterima. Kolom dibaca berdasarkan nama, bukan urutan. Baris kosong diabaikan.',
      '',
    ],
  ];
  guideRows.forEach((values, index) => {
    const row = guide.getRow(index + 3);
    row.values = values.map((value) => value || '—');
    row.height = index === 0 ? 26 : 56;
    const bodyColor = index % 2 ? 'FFFFFFFF' : 'FFF8FAFC';
    row.eachCell((cell) => styleCell(cell, index === 0, index === 0 ? 'FF1E3A8A' : bodyColor));
  });
  const exampleRow = guideRows.length + 5;
  guide.mergeCells(exampleRow, 1, exampleRow, 3);
  guide.getCell(exampleRow, 1).value = 'CONTOH SAJA — ganti nomor, nama dan kategori sesuai akun baru pada site.';
  guide.getCell(exampleRow, 1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(exampleRow).height = 26;
  [
    ['1-XXXX Kas & Bank | 1-19000 | Kas dan Bank Proyek', 'Tidak | tanpa pajak | tanpa induk', 'Akun induk'],
    ['1-XXXX Kas & Bank | 1-19001 | Kas Proyek', 'Tidak | tanpa pajak | induk 1-19000', 'Sub akun'],
    ['1-XXXX Aktiva Tetap | 1-59001 | Akumulasi Penyusutan Proyek', 'Ya | tanpa pajak | tanpa induk', 'Akun kontra'],
  ].forEach((values, index) => {
    const row = guide.getRow(exampleRow + index + 1);
    row.values = values;
    row.height = 30;
    row.eachCell((cell) => styleCell(cell, false, index % 2 ? 'FFF8FAFC' : 'FFFFFFFF'));
  });
  guide.views = [{ state: 'frozen', ySplit: 3 }];
  // Keep category and tax dropdown values in hidden guide columns.
  guide.getColumn('E').hidden = true;
  categories.forEach((category, index) => {
    guide.getCell(index + 4, 5).value = categoryImportLabel(category);
  });

  guide.getColumn('F').hidden = true;
  taxes.forEach((tax, index) => {
    guide.getCell(index + 4, 6).value = tax.name;
  });

  const accountReference = workbook.addWorksheet('Referensi Akun');
  accountReference.columns = [
    { header: 'Nomor Akun', width: 26 },
    { header: 'Nama Akun', width: 48 },
    { header: 'Kategori', width: 44 },
    { header: 'Bisa Jadi Induk', width: 18 },
    { header: 'Alasan Tidak Bisa Jadi Induk', width: 60 },
    { header: '', width: 4 },
    { header: 'Pilihan Induk', width: 20 },
  ];
  accountReference.getRow(1).height = 26;
  accountReference.getRow(1).eachCell((cell) => styleCell(cell, true, 'FF1E3A8A'));
  referenceAccounts.forEach((account) => {
    const canBeHead = account.canBeHead !== false;
    const row = accountReference.addRow([
      account.accountNumber,
      account.name,
      categoryImportLabel(account.category),
      canBeHead ? 'Ya' : 'Tidak',
      canBeHead ? '' : account.headBlockReason || '',
    ]);
    row.height = 24;
    for (let col = 1; col <= 5; col += 1) {
      const cell = row.getCell(col);
      styleCell(cell, false, row.number % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.numFmt = '@';
    }
  });
  // Dropdown source for Nomor Akun Induk: eligible parents only, kept in a hidden column.
  headAccounts.forEach((account, index) => {
    const cell = accountReference.getCell(index + 2, 7);
    cell.value = account.accountNumber;
    cell.numFmt = '@';
  });
  accountReference.getColumn('F').hidden = true;
  accountReference.getColumn('G').hidden = true;
  accountReference.views = [{ state: 'frozen', ySplit: 1 }];
  accountReference.autoFilter = 'A1:E1';
  return workbook;
};

module.exports = { createTemplateWorkbook, HEADER_ROW, SHEET_NAME, MAX_IMPORT_ROWS };
