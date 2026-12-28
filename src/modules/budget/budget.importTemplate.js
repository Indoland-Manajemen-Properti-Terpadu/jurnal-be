/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { excelMoneyFormat, roundMoney } = require('../../utils/money');
const {
  MONTHS,
  MONTH_KEYS,
  RARELY_BUDGETED,
  idOf,
  labelOf,
  eligibleAccounts,
  sectionName,
} = require('./budget.importRules');

// Layout and copy: Web-Jurnal-Proapps a1b4f42, budgetImport.js + importSheet.js.
// Keep this workbook independent of master-data templates: every visible sheet follows that prototype.
const COLORS = { navy: 'FF002B7F', blue: 'FF0284C7', title: 'FF1E3A8A', text: 'FF0F172A', line: 'FFE2E8F0' };
const ACCOUNT_RULE =
  'Sudah terisi akun laba rugi yang biasa dianggarkan. Akun lain bisa dipilih dari lembar Referensi Akun. Satu akun hanya boleh muncul satu kali.';
const MONTH_RULE =
  'Angka tanpa Rp dan pemisah ribuan, dibulatkan ke rupiah. Beban juga ditulis sebagai angka positif. Kosong berarti Rp 0 untuk bulan itu.';
const ANNUAL_RULE =
  'Isi ini saja bila anggarannya sama tiap bulan; dibagi rata ke 12 bulan. Kosongkan bila kolom bulan sudah diisi.';
const BUDGET_IMPORT = {
  title: 'ANGGARAN',
  sheet: 'Template Anggaran',
  rejectAllFormulas: true,
  columns: [
    { key: 'account', title: 'Akun', group: 'AKUN', width: 50, required: true, rule: ACCOUNT_RULE },
    ...MONTHS.map((title, index) => ({
      key: MONTH_KEYS[index],
      title,
      group: 'ANGGARAN PER BULAN',
      width: 18,
      type: 'money',
      rule: MONTH_RULE,
    })),
    { key: 'annual', title: 'Setahun', group: 'ATAU SETAHUN', width: 20, type: 'money', rule: ANNUAL_RULE },
  ],
};
const font = (size = 10, color = COLORS.text, bold = false, italic = false) => ({
  name: 'Calibri',
  family: 2,
  size,
  color: { argb: color },
  ...(bold ? { bold } : {}),
  ...(italic ? { italic } : {}),
});
const border = () =>
  Object.fromEntries(
    ['left', 'right', 'top', 'bottom'].map((side) => [side, { style: 'thin', color: { argb: COLORS.line } }])
  );
const bodyStyle = (index, numFmt) => ({
  font: font(),
  border: border(),
  alignment: { vertical: 'middle', wrapText: true },
  fill: {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: index % 2 ? 'FFF8FAFC' : 'FFFFFFFF' },
    bgColor: { indexed: 64 },
  },
  ...(numFmt ? { numFmt } : {}),
});
const headerStyle = (fill, size = 10, horizontal = 'center') => ({
  font: font(size, 'FFFFFFFF', true),
  border: border(),
  alignment: { vertical: 'middle', horizontal, wrapText: true },
  fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: fill }, bgColor: { indexed: 64 } },
});
const writeRow = (sheet, number, values, style, height) => {
  const row = sheet.getRow(number);
  row.height = height;
  values.forEach((value, index) => {
    const cell = row.getCell(index + 1);
    if (!cell.isMerged || cell.master.address === cell.address) cell.value = value;
    cell.style = typeof style === 'function' ? style(index) : style;
  });
};
const addSheet = (workbook, name, widths, freezeRows, { freezeCols = 0, fit = false, landscape = false, tabColor } = {}) => {
  const sheet = workbook.addWorksheet(name, {
    properties: { defaultRowHeight: 18, ...(tabColor ? { tabColor: { argb: tabColor } } : {}) },
  });
  sheet.columns = widths.map((width) => ({ width }));
  const topLeftCell = `${String.fromCharCode(65 + freezeCols)}${freezeRows + 1}`;
  sheet.views = [
    { state: 'frozen', xSplit: freezeCols, ySplit: freezeRows, topLeftCell, activeCell: topLeftCell, showGridLines: true },
  ];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: fit,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: fit,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  return sheet;
};

const addGuide = (workbook, year, firstAccount) => {
  const sheet = addSheet(workbook, 'Petunjuk Pengisian', [27, 96, 35], 3, { fit: true, tabColor: COLORS.blue });
  sheet.mergeCells('A1:C1');
  writeRow(
    sheet,
    1,
    [`PROAPPS — PETUNJUK PENGISIAN ANGGARAN ${year}`],
    { font: font(13, COLORS.title, true), alignment: { vertical: 'middle' } },
    26
  );
  writeRow(sheet, 3, ['Nama Kolom', 'Aturan Pengisian', 'Contoh Isian'], headerStyle(COLORS.title, 10, 'left'), 26);
  const guide = [
    ...BUDGET_IMPORT.columns.map((column) => {
      let example = column.type === 'money' ? '10000000' : firstAccount || '—';
      if (column.key === 'annual') example = '120000000';
      return [column.title, `${column.required ? 'Wajib' : 'Opsional'}. ${column.rule}`, example];
    }),
    [
      'Menghapus akun',
      'Akun yang tidak jadi dianggarkan dihapus di halaman anggaran, bukan dengan mengosongkan barisnya di file.',
      '—',
    ],
    [
      'CSV',
      'CSV UTF-8 juga diterima, dengan pemisah koma atau titik koma. Gunakan judul kolom yang sama pada baris pertama.',
      'Akun,Januari,Februari',
    ],
    [
      'Cara mengisi',
      'Lembar Template Anggaran sudah berisi daftar akun beserta angka yang sedang tampil di halaman. Ubah angkanya saja. Gunakan nilai, bukan rumus Excel. Contoh di bawah tidak ikut diimpor.',
      '—',
    ],
    [
      'Hasil impor',
      'Angka di file menggantikan isian akun yang sama di halaman. Akun yang kosong atau tidak ada di file tidak berubah. Anggaran baru tersimpan setelah Anda menekan Simpan draf atau Ajukan persetujuan, jadi file yang sama aman diunggah ulang.',
      '—',
    ],
  ];
  guide.forEach((values, index) => writeRow(sheet, index + 4, values, bodyStyle(index), 56));
  const exampleRow = guide.length + 6;
  sheet.mergeCells(`A${exampleRow}:C${exampleRow}`);
  writeRow(
    sheet,
    exampleRow,
    ['CONTOH SAJA — ganti sesuai data Anda'],
    { font: font(10, COLORS.title, true), alignment: { vertical: 'middle' } },
    26
  );
  [
    ['Angka berbeda tiap bulan', 'Januari 10000000 | Februari 12000000 | dan seterusnya', 'Setahun dikosongkan'],
    ['Angka sama tiap bulan', 'Setahun 120000000', 'Kolom bulan dikosongkan; tiap bulan menjadi 10000000'],
  ].forEach((values, index) => writeRow(sheet, exampleRow + index + 1, values, bodyStyle(index), 30));
};
const addReferences = (workbook, accounts) => {
  const sheet = addSheet(workbook, 'Referensi Akun', [48, 48], 1);
  writeRow(sheet, 1, ['Akun', 'Kelompok'], headerStyle(COLORS.title, 10, 'left'), 26);
  accounts.forEach((account, index) =>
    writeRow(sheet, index + 2, [labelOf(account), sectionName(account)], bodyStyle(index, '@'), 24)
  );
  sheet.autoFilter = 'A1:B1';
};

/** Reproduce all three sheets of prototype a1b4f42; use live site accounts and the site's money display precision. */
const createBudgetTemplate = (accounts, lines, year, precision) => {
  const eligible = eligibleAccounts(accounts);
  const values = new Map();
  lines.forEach((line) => {
    const key = String(line.account);
    if (!values.has(key)) values.set(key, Array(12).fill(0));
    values.get(key)[line.month - 1] = roundMoney(line.amount, 0);
  });
  const listed = eligible.filter((account) => values.has(idOf(account)) || !RARELY_BUDGETED.has(account.accountNumber));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ProApps Jurnal';
  workbook.title = 'Template impor anggaran';
  const sheet = addSheet(
    workbook,
    BUDGET_IMPORT.sheet,
    BUDGET_IMPORT.columns.map((column) => column.width),
    5,
    { freezeCols: 1, fit: true, landscape: true }
  );
  sheet.mergeCells('A1:N1');
  writeRow(
    sheet,
    1,
    [`PROAPPS — TEMPLATE IMPOR ANGGARAN ${year}`],
    { font: font(14, COLORS.title, true), alignment: { vertical: 'middle' } },
    26
  );
  sheet.mergeCells('A2:N2');
  writeRow(
    sheet,
    2,
    ['Isi kolom bulan, atau kolom Setahun saja untuk dibagi rata. Akun yang tidak dianggarkan dibiarkan kosong.'],
    { font: font(10, 'FF64748B', false, true), alignment: { vertical: 'middle', wrapText: true } },
    30
  );
  sheet.mergeCells('B4:M4');
  writeRow(
    sheet,
    4,
    ['LANGKAH 1: AKUN', 'LANGKAH 2: ANGGARAN PER BULAN', ...Array(11).fill(''), 'LANGKAH 3: ATAU SETAHUN'],
    (index) => headerStyle(index > 0 && index < 13 ? COLORS.blue : COLORS.navy, 11),
    24
  );
  writeRow(
    sheet,
    5,
    BUDGET_IMPORT.columns.map((column) => `${column.title}${column.required ? ' *' : ''}`),
    (index) => headerStyle(index > 0 && index < 13 ? COLORS.blue : COLORS.navy),
    32
  );
  listed.forEach((account, index) =>
    writeRow(
      sheet,
      index + 6,
      [labelOf(account), ...(values.get(idOf(account)) || Array(12).fill('')), ''],
      (column) => bodyStyle(index, column ? excelMoneyFormat(precision) : '@'),
      24
    )
  );
  sheet.autoFilter = 'A5:N5';
  if (eligible.length) {
    sheet.dataValidations.add('A6:A5005', {
      type: 'list',
      allowBlank: false,
      showErrorMessage: true,
      errorStyle: 'stop',
      errorTitle: 'Pilihan tidak valid',
      error: 'Pilih Akun dari lembar Referensi Akun.',
      formulae: [`'Referensi Akun'!$A$2:$A$${eligible.length + 1}`],
    });
  }
  addGuide(workbook, year, eligible[0] && labelOf(eligible[0]));
  // Like the prototype, omit the reference sheet when the site has no eligible accounts.
  if (eligible.length) addReferences(workbook, eligible);
  return workbook;
};
module.exports = { BUDGET_IMPORT, createBudgetTemplate };
