/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { COLUMNS, MAX_IMPORT_ROWS } = require('./journal.import');
const { excelMoneyFormat, DEFAULT_PRECISION } = require('../../utils/money');

const HEADER_ROW = 5;
const SHEET_NAME = 'Journal Template';
const border = (color) =>
  Object.fromEntries(['top', 'bottom', 'left', 'right'].map((side) => [side, { style: 'thin', color: { argb: color } }]));
const fill = (color) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: color } });

/** Match the contact template: Calibri, blue group bands, white headers and alternating rows. */
const createTemplateWorkbook = (accounts = [], precision = DEFAULT_PRECISION) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  sheet.columns = COLUMNS.map((column) => ({ width: column.width }));
  sheet.mergeCells('A1:G1');
  sheet.getCell('A1').value = 'PROAPPS — JOURNAL BATCH IMPORT TEMPLATE';
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  sheet.getCell('A1').alignment = { vertical: 'middle' };
  sheet.getRow(1).height = 26;
  sheet.mergeCells('A2:G2');
  sheet.getCell('A2').value =
    'Isi mulai baris 6. Kolom (*) wajib. Satu kode kelompok = satu jurnal. Nomor jurnal dibuat otomatis saat disimpan. Minimal 2 akun berbeda; total debit = kredit.';
  sheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sheet.getCell('A2').alignment = { wrapText: true, vertical: 'middle' };
  sheet.getRow(2).height = 30;

  const groups = [
    { from: 1, to: 2, title: 'STEP 1: JOURNAL', color: 'FF002B7F' },
    { from: 3, to: 4, title: 'STEP 2: ACCOUNT & DESCRIPTION', color: 'FF0284C7' },
    { from: 5, to: 7, title: 'STEP 3: AMOUNTS & NOTES', color: 'FF002B7F' },
  ];
  groups.forEach((group) => {
    sheet.mergeCells(4, group.from, 4, group.to);
    sheet.getCell(4, group.from).value = group.title;
    for (let col = group.from; col <= group.to; col += 1) {
      [4, HEADER_ROW].forEach((row) => {
        const cell = sheet.getCell(row, col);
        cell.font = { name: 'Calibri', size: row === 4 ? 11 : 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = fill(group.color);
        cell.border = border('FFCBD5E1');
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      });
    }
  });
  sheet.getRow(4).height = 24;
  sheet.getRow(HEADER_ROW).height = 28;
  COLUMNS.forEach((column, i) => {
    sheet.getCell(HEADER_ROW, i + 1).value = column.title + (column.required ? ' *' : '');
  });
  for (let row = 6; row <= 105; row += 1) {
    sheet.getRow(row).height = 24;
    COLUMNS.forEach((column, i) => {
      const cell = sheet.getCell(row, i + 1);
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = fill(row % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.border = border('FFE2E8F0');
      cell.alignment = { vertical: 'middle', horizontal: ['debit', 'credit'].includes(column.key) ? 'right' : 'left' };
      if (['debit', 'credit'].includes(column.key)) {
        cell.numFmt = excelMoneyFormat(precision);
        cell.dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          formulae: [0],
          allowBlank: true,
          showErrorMessage: true,
          errorTitle: 'Nominal tidak valid',
          error: 'Masukkan angka nol atau positif.',
        };
      } else cell.numFmt = '@';
      if (column.key === 'transactionDate')
        cell.note = 'DD/MM/YYYY atau YYYY-MM-DD. Tanggal harus sama pada seluruh baris satu jurnal.';
    });
  }
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW, topLeftCell: 'B6' }];
  sheet.autoFilter = 'A5:G5';

  const guide = workbook.addWorksheet('Reference & Options Guide', { properties: { tabColor: { argb: 'FF0284C7' } } });
  guide.columns = [{ width: 27 }, { width: 96 }, { width: 35 }];
  guide.mergeCells('A1:C1');
  guide.getCell('A1').value = 'PROAPPS — JOURNAL OPTIONS & VALIDATION REFERENCE';
  guide.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(1).height = 26;
  const guideRows = [
    ['Field Name', 'Input Rule', 'Example Value'],
    [
      'Journal Code',
      'Wajib, maksimal 50 karakter. Kode ini hanya mengelompokkan baris dalam file, bukan nomor jurnal sistem. Ulangi kode yang sama untuk satu jurnal; gunakan kode berbeda untuk jurnal berbeda. Peka huruf besar/kecil.',
      'J1, J2',
    ],
    [
      'Nomor jurnal otomatis',
      'Nomor jurnal dibuat sistem saat disimpan, bukan saat pratinjau. Kode J1 boleh dipakai lagi pada file lain atau bulan berikutnya. Hasil import menampilkan kode dan nomor jurnal sistem.',
      'J1 → nomor dari sistem',
    ],
    [
      'Transaction Date',
      'Wajib. DD/MM/YYYY atau YYYY-MM-DD, atau tanggal Excel. Sama untuk satu jurnal. Periode terkunci tidak dapat diimport.',
      '01/12/2026',
    ],
    [
      'Account Number',
      'Wajib. Nomor akun aktif yang dapat diposting dari lembar Account Reference. Akun induk tidak dapat digunakan.',
      '1-10001',
    ],
    [
      'Description',
      'Opsional. Deskripsi untuk setiap baris jurnal. Label Opening Balance khusus untuk menu Saldo Awal.',
      'Penerimaan kas',
    ],
    [
      'Debit / Credit',
      'Isi tepat satu sisi per baris dengan angka positif. Gunakan angka Excel atau teks desimal tanpa pemisah ribuan/simbol mata uang. Desimal dipertahankan saat disimpan.',
      '1000.125 atau 1000,125',
    ],
    ['Notes', 'Opsional. Catatan satu jurnal; isi di baris pertama atau ulangi catatan yang sama.', 'Setoran modal'],
    [
      'Keseimbangan',
      'Minimal 2 baris dan 2 akun berbeda per jurnal. Jumlah debit harus sama dengan kredit, termasuk semua digit desimal.',
      'D 0.1 + D 0.2 = K 0.3',
    ],
    [
      'Format nominal',
      'Tampilan nominal mengikuti presisi site. Digit desimal asli tetap diimport walaupun tampilan Excel membulatkannya.',
      `Presisi tampilan: ${precision}`,
    ],
    [
      'Cara mengisi',
      'Lembar Journal Template sengaja kosong. Isi mulai baris 6; salin format baris bila memerlukan lebih dari 100 baris. Contoh di bawah tidak ikut diimport.',
      '',
    ],
    [
      'Hasil import',
      `Maksimal ${MAX_IMPORT_ROWS} baris data. Periksa pratinjau sebelum menekan Simpan Jurnal. Semua jurnal disimpan sekaligus; jika satu baris gagal, tidak ada jurnal yang tersimpan. Jangan unggah ulang file yang sudah berhasil.`,
      '',
    ],
    [
      'CSV lama',
      'Tetap didukung. Gunakan 7 kolom yang sama (header camelCase juga diterima); delimiter koma atau titik koma. Nominal desimal berkoma dalam CSV delimiter koma harus diberi tanda kutip.',
      '"1000,125"',
    ],
  ];
  guideRows.forEach((values, i) => {
    const row = guide.getRow(i + 3);
    row.values = values;
    row.height = i === 0 ? 26 : 44;
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, bold: i === 0, color: { argb: i === 0 ? 'FFFFFFFF' : 'FF0F172A' } };
      const bodyColor = i % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF';
      cell.fill = fill(i === 0 ? 'FF1E3A8A' : bodyColor);
      cell.border = border('FFE2E8F0');
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
  });
  const exampleRow = guideRows.length + 5;
  guide.mergeCells(exampleRow, 1, exampleRow, 3);
  guide.getCell(exampleRow, 1).value =
    'CONTOH SAJA — salin ke template dan ganti kode kelompok, tanggal serta akun sesuai site.';
  guide.getCell(exampleRow, 1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(exampleRow).height = 26;
  guide.getCell(exampleRow + 1, 1).value = 'J1 | 01/12/2026';
  guide.getCell(exampleRow + 1, 2).value = 'Akun kas (pilih nomor dari Account Reference)';
  guide.getCell(exampleRow + 1, 3).value = 'Debit 1000.125';
  guide.getCell(exampleRow + 2, 1).value = 'J1 | 01/12/2026';
  guide.getCell(exampleRow + 2, 2).value = 'Akun modal (pilih nomor dari Account Reference)';
  guide.getCell(exampleRow + 2, 3).value = 'Credit 1000.125';
  guide.views = [{ state: 'frozen', ySplit: 3 }];

  const reference = workbook.addWorksheet('Account Reference');
  reference.columns = [
    { header: 'Account Number', width: 26 },
    { header: 'Account Name', width: 60 },
  ];
  reference.getRow(1).height = 26;
  reference.getRow(1).eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill('FF1E3A8A');
  });
  accounts.forEach((account) => {
    const row = reference.addRow([String(account.accountNumber), account.name]);
    row.getCell(1).numFmt = '@';
    row.height = 24;
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = fill(row.number % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
      cell.border = border('FFE2E8F0');
    });
  });
  reference.views = [{ state: 'frozen', ySplit: 1 }];
  reference.autoFilter = 'A1:B1';
  if (accounts.length) {
    for (let row = 6; row <= 105; row += 1) {
      sheet.getCell(row, 3).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'Account Reference'!$A$2:$A$${accounts.length + 1}`],
        showErrorMessage: true,
        errorTitle: 'Nomor akun tidak valid',
        error: 'Pilih nomor akun dari lembar Account Reference.',
      };
    }
  }
  return workbook;
};

module.exports = { createTemplateWorkbook, HEADER_ROW, SHEET_NAME };
