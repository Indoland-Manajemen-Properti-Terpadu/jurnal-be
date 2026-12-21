/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { MAX_ACCOUNT_DEPTH } = require('./account.hierarchy');
const { categoryImportLabel } = require('./account.numbering');
const { MAX_ACCOUNT_NAME_LENGTH } = require('./account.constant');

const HEADER_ROW = 5;
const SHEET_NAME = 'Account Template';
const MAX_IMPORT_ROWS = 5000;
const COLUMNS = [
  { title: 'Category', required: true, width: 40 },
  { title: 'Account Number', required: true, width: 24 },
  { title: 'Account Name', required: true, width: 40 },
  { title: 'Is Contra (Ya/Tidak)', width: 23 },
  { title: 'Default Tax', width: 30 },
  { title: 'Description', width: 40 },
  { title: 'Head Account Number', width: 26 },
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
const createTemplateWorkbook = (categories = [], taxes = [], headAccounts = []) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  sheet.columns = COLUMNS.map((column) => ({ width: column.width }));
  sheet.mergeCells('A1:G1');
  sheet.getCell('A1').value = 'PROAPPS — ACCOUNT BATCH IMPORT TEMPLATE';
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  sheet.getCell('A1').alignment = { vertical: 'middle' };
  sheet.getRow(1).height = 26;
  sheet.mergeCells('A2:G2');
  sheet.getCell('A2').value =
    'Isi mulai baris 6. Kolom (*) wajib. Pilih Category dan Default Tax dari daftar. Satu baris = satu akun baru. Saldo awal diisi melalui menu Saldo Awal.';
  sheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sheet.getCell('A2').alignment = { vertical: 'middle', wrapText: true };
  sheet.getRow(2).height = 30;
  [
    { from: 1, to: 3, title: 'STEP 1: CATEGORY & ACCOUNT', color: 'FF002B7F' },
    { from: 4, to: 5, title: 'STEP 2: CONTRA & TAX', color: 'FF0284C7' },
    { from: 6, to: 7, title: 'STEP 3: NOTES & HIERARCHY', color: 'FF002B7F' },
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
  workbook.definedNames.add(
    `'Reference & Options Guide'!$E$4:$E$${Math.max(4, categories.length + 3)}`,
    'AccountCategories'
  );
  workbook.definedNames.add(`'Tax Reference'!$A$2:$A$${Math.max(2, taxes.length + 1)}`, 'AccountTaxes');
  workbook.definedNames.add(`'Account References'!$A$2:$A$${Math.max(2, headAccounts.length + 1)}`, 'ImportHeadAccounts');
  [
    { column: 'A', formula: 'AccountCategories', allowBlank: false, error: 'Pilih nama kategori dari daftar Category.' },
    { column: 'D', formula: '"Ya,Tidak"', allowBlank: true, error: 'Pilih Ya atau Tidak.' },
    {
      column: 'E',
      formula: 'AccountTaxes',
      allowBlank: true,
      error: 'Pilih pajak dari daftar Default Tax atau kosongkan. Pilihan berasal dari Settings > Tax pada site ini.',
    },
    {
      column: 'G',
      formula: 'ImportHeadAccounts',
      allowBlank: true,
      errorStyle: 'warning',
      errorTitle: 'Periksa akun induk',
      error:
        'Pilih nomor dari Account References atau isi nomor akun induk baru pada baris lain di file. Kategori harus sama.',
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

  const guide = workbook.addWorksheet('Reference & Options Guide', { properties: { tabColor: { argb: 'FF0284C7' } } });
  guide.columns = [{ width: 27 }, { width: 96 }, { width: 35 }];
  guide.mergeCells('A1:C1');
  guide.getCell('A1').value = 'PROAPPS — ACCOUNT OPTIONS & VALIDATION REFERENCE';
  guide.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(1).height = 26;
  const guideRows = [
    ['Field Name', 'Input Rule', 'Example Value'],
    [
      'Category',
      'Wajib. Pilih kategori dari daftar. Angka di depan nama kategori menunjukkan awalan nomor akun, misalnya 1-XXXX untuk akun berawalan 1.',
      '1-XXXX Kas & Bank',
    ],
    [
      'Account Number',
      'Wajib. Format X-XXXXX (contoh 1-19001) atau kode angka lama 4-50 digit, tanpa spasi. Unik pada site dan file. Awalan harus sesuai angka pada pilihan Category.',
      '1-19001',
    ],
    [
      'Account Name',
      `Wajib. Maksimal ${MAX_ACCOUNT_NAME_LENGTH} karakter. Unik pada site dan file (huruf besar/kecil dianggap sama).`,
      'Kas Proyek',
    ],
    [
      'Is Contra',
      'Opsional. Ya/Tidak; kosong berarti Tidak. Akun kontra memiliki saldo normal berlawanan dengan kategori.',
      'Tidak',
    ],
    [
      'Default Tax',
      'Opsional. Pilih nama pajak dari daftar atau lembar Tax Reference, sesuai Settings > Tax pada site. Kosongkan jika tanpa pajak. Akun induk tidak boleh memiliki pajak default.',
      taxes.length ? taxes[0].name : 'Kosong (belum ada pajak pada site)',
    ],
    ['Description', 'Opsional. Keterangan akun.', 'Kas operasional proyek'],
    [
      'Head Account Number',
      `Opsional. Pilih nomor induk dari daftar; lihat nama dan kategori pada Account References. Nomor induk baru pada baris lain di file juga boleh diisi. Harus satu kategori. Induk tidak boleh diarsip, sudah diposting, atau sedang dipakai pengaturan/dokumen. Maksimal ${MAX_ACCOUNT_DEPTH} level tanpa siklus.`,
      '1-19000',
    ],
    ['Saldo awal', 'Saldo awal tidak diimport di sini. Gunakan menu Saldo Awal.', ''],
    [
      'CSV',
      'CSV UTF-8 juga diterima, dengan pemisah koma atau titik koma. Gunakan header yang sama pada baris pertama. Preview dan commit memakai file asli yang sama beserta previewToken. Seluruh baris harus valid.',
      'Category,Account Number,Account Name',
    ],
    [
      'Cara mengisi',
      'Lembar Account Template sengaja kosong. Isi mulai baris 6. Salin format baris jika memerlukan lebih dari 100 baris. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimport.',
      '',
    ],
    [
      'Hasil import',
      `Maksimal ${MAX_IMPORT_ROWS} baris data. Periksa pratinjau sebelum menekan Simpan Akun. Semua akun disimpan sekaligus; jika satu baris gagal, tidak ada akun tersimpan. Jangan unggah ulang file yang sudah berhasil.`,
      '',
    ],
    [
      'File lama',
      'Template lama tetap diterima dengan nama kategori tanpa awalan, atau kode pada kolom Category ID (termasuk export akun). Kolom dibaca berdasarkan nama, bukan urutan. Baris kosong diabaikan.',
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
  // Keep dropdown values in a hidden guide column so no separate category reference sheet is needed.
  guide.getColumn('E').hidden = true;
  categories.forEach((category, index) => {
    guide.getCell(index + 4, 5).value = categoryImportLabel(category);
  });

  const taxReference = workbook.addWorksheet('Tax Reference');
  taxReference.columns = [
    { header: 'Tax Name', width: 48 },
    { header: 'Tax Code', width: 32 },
  ];
  taxReference.getRow(1).height = 26;
  taxReference.getRow(1).eachCell((cell) => styleCell(cell, true, 'FF1E3A8A'));
  taxes.forEach((tax) => {
    const row = taxReference.addRow([tax.name, tax.taxCode || '']);
    row.height = 24;
    row.eachCell((cell) => {
      styleCell(cell, false, row.number % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.numFmt = '@';
    });
  });
  taxReference.views = [{ state: 'frozen', ySplit: 1 }];
  taxReference.autoFilter = 'A1:B1';

  const accountReference = workbook.addWorksheet('Account References');
  accountReference.columns = [
    { header: 'Account Number', width: 26 },
    { header: 'Account Name', width: 48 },
    { header: 'Category', width: 44 },
  ];
  accountReference.getRow(1).height = 26;
  accountReference.getRow(1).eachCell((cell) => styleCell(cell, true, 'FF1E3A8A'));
  headAccounts.forEach((account) => {
    const row = accountReference.addRow([account.accountNumber, account.name, categoryImportLabel(account.category)]);
    row.height = 24;
    row.eachCell((cell) => {
      styleCell(cell, false, row.number % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.numFmt = '@';
    });
  });
  accountReference.views = [{ state: 'frozen', ySplit: 1 }];
  accountReference.autoFilter = 'A1:C1';
  return workbook;
};

module.exports = { createTemplateWorkbook, HEADER_ROW, SHEET_NAME, MAX_IMPORT_ROWS };
