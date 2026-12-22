/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { excelMoneyFormat } = require('../../utils/money');
const { HEADER_ROW, MAX_IMPORT_ROWS, referenceOptions } = require('./productImport.columns');

const styleCell = (cell, header = false, color = 'FFFFFFFF') => {
  cell.font = { name: 'Calibri', size: 10, bold: header, color: { argb: header ? 'FFFFFFFF' : 'FF0F172A' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
  cell.border = Object.fromEntries(
    ['top', 'bottom', 'left', 'right'].map((side) => [side, { style: 'thin', color: { argb: 'FFE2E8F0' } }])
  );
  cell.alignment = { vertical: 'middle', wrapText: true };
};

const ruleFor = (column) => {
  if (column.type === 'money')
    return 'Opsional. Angka nol atau positif tanpa pemisah ribuan; gunakan titik untuk desimal. Harga tidak dibulatkan saat disimpan.';
  if (column.type === 'number')
    return 'Opsional. Angka nol atau positif. Kosong berarti 0. Stok awal diisi melalui menu stok.';
  if (column.type === 'boolean') return `Pilih Ya/Tidak. Kosong berarti ${column.defaultValue ? 'Ya' : 'Tidak'}.`;
  if (column.type === 'productType')
    return 'Pilih Barang/Jasa. Kosong berarti Barang. Produk jasa tidak boleh dilacak stoknya.';
  if (column.source)
    return 'Opsional. Pilih dari daftar site aktif. Kategori, satuan, dan pajak memakai nama; akun memakai nomor akun yang dapat diposting sesuai jenisnya.';
  if (column.key === 'sku') return 'Opsional. Unik pada site dan file, maksimal 100 karakter. Kosong akan dibuat otomatis.';
  return column.required ? 'Wajib. Nama harus unik pada site dan file (huruf besar/kecil dianggap sama).' : 'Opsional.';
};

/** Styled blank workbook matching the COA layout, with hidden dropdown sources and an account reference sheet. */
const createTemplateWorkbook = (definition, context = {}, precision) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(definition.sheet);
  const count = definition.columns.length;
  sheet.columns = definition.columns.map((column) => ({ width: column.key === 'name' ? 40 : 28 }));
  sheet.mergeCells(1, 1, 1, count);
  sheet.getCell('A1').value = `PROAPPS — ${definition.title} BATCH IMPORT TEMPLATE`;
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  sheet.getRow(1).height = 26;
  sheet.mergeCells(2, 1, 2, count);
  sheet.getCell('A2').value =
    'Isi mulai baris 6. Kolom (*) wajib. Satu baris = satu data baru. Lihat petunjuk. Periksa pratinjau sebelum menyimpan.';
  sheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sheet.getCell('A2').alignment = { vertical: 'middle', wrapText: true };
  sheet.getRow(2).height = 32;
  (definition.groups || [{ from: 1, to: count, title: `STEP 1: ${definition.title}` }]).forEach((group, index) => {
    const color = index % 2 ? 'FF0284C7' : 'FF002B7F';
    sheet.mergeCells(4, group.from, 4, group.to);
    sheet.getCell(4, group.from).value = group.title;
    for (let col = group.from; col <= group.to; col += 1) {
      [4, HEADER_ROW].forEach((row) => {
        styleCell(sheet.getCell(row, col), true, color);
        sheet.getCell(row, col).alignment.horizontal = 'center';
      });
    }
  });
  sheet.getRow(4).height = 24;
  sheet.getRow(HEADER_ROW).height = 32;
  const guide = workbook.addWorksheet('Reference & Options Guide');
  guide.columns = [{ width: 28 }, { width: 100 }, { width: 32 }];
  guide.mergeCells('A1:C1');
  guide.getCell('A1').value = `PROAPPS — ${definition.title} OPTIONS & VALIDATION REFERENCE`;
  guide.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
  guide.getRow(1).height = 26;
  [
    ['Field Name', 'Input Rule', 'Example Value'],
    ...definition.columns.map((column) => [
      column.title,
      ruleFor(column),
      column.options?.[0] || (column.type === 'money' ? '1000.25' : '—'),
    ]),
    [
      'Cara mengisi',
      'Data mulai baris 6. Baris kosong diabaikan. Gunakan nilai, bukan rumus Excel. Format 100 baris pertama dapat disalin sampai batas 5000 baris. CSV UTF-8 dengan header yang sama juga diterima.',
      '',
    ],
    [
      'Hasil import',
      'Semua baris harus valid. Seluruh data disimpan dalam satu transaksi. Jika satu baris gagal, tidak ada data tersimpan. Jangan unggah ulang file yang sudah berhasil.',
      '',
    ],
    [
      'Referensi',
      'Untuk produk, buat kategori dan satuan terlebih dahulu. Pilihan mengikuti Settings pada site aktif. Gambar dan stok awal tidak diimport melalui template ini.',
      '',
    ],
  ].forEach((values, index) => {
    const row = guide.getRow(index + 3);
    row.values = values;
    row.height = index === 0 ? 26 : 60;
    const bodyColor = index % 2 ? 'FFFFFFFF' : 'FFF8FAFC';
    row.eachCell((cell) => styleCell(cell, index === 0, index === 0 ? 'FF1E3A8A' : bodyColor));
  });
  guide.views = [{ state: 'frozen', ySplit: 3 }];
  definition.columns.forEach((column, index) => {
    const number = index + 1;
    sheet.getCell(HEADER_ROW, number).value = `${column.title}${column.required ? ' *' : ''}`;
    for (let row = 6; row <= 105; row += 1) {
      const cell = sheet.getCell(row, number);
      sheet.getRow(row).height = 24;
      styleCell(cell, false, row % 2 ? 'FFF8FAFC' : 'FFFFFFFF');
      cell.numFmt = column.type === 'money' ? excelMoneyFormat(precision) : '@';
    }
    if (column.options || column.source) {
      const options = column.options || referenceOptions(column, context).map((option) => option.value);
      const sourceColumn = guide.getColumn(index + 5);
      sourceColumn.hidden = true;
      options.forEach((value, row) => {
        guide.getCell(row + 4, index + 5).value = value;
      });
      const name = `ImportOptions${number}`;
      workbook.definedNames.add(
        `'Reference & Options Guide'!$${sourceColumn.letter}$4:$${sourceColumn.letter}$${Math.max(4, options.length + 3)}`,
        name
      );
      const { letter } = sheet.getColumn(number);
      sheet.dataValidations.add(`${letter}6:${letter}${HEADER_ROW + MAX_IMPORT_ROWS}`, {
        type: 'list',
        allowBlank: true,
        formulae: [name],
        showErrorMessage: true,
        errorStyle: 'stop',
        errorTitle: 'Pilihan tidak valid',
        error: 'Pilih nilai dari daftar atau kosongkan jika opsional.',
      });
    }
  });
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW, topLeftCell: 'B6' }];
  sheet.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: count } };
  if (definition.title === 'PRODUCT') {
    const accounts = workbook.addWorksheet('Account References');
    accounts.columns = [
      { header: 'Account Number', width: 26 },
      { header: 'Account Name', width: 48 },
      { header: 'Category', width: 36 },
    ];
    accounts.getRow(1).eachCell((cell) => styleCell(cell, true, 'FF1E3A8A'));
    const acceptedIds = new Set(
      definition.columns
        .filter((column) => column.source && !['categories', 'units', 'taxes'].includes(column.source))
        .flatMap((column) => referenceOptions(column, context).map((option) => option.id))
    );
    (context.accounts || [])
      .filter((account) => acceptedIds.has(String(account._id)))
      .forEach((account) => {
        const row = accounts.addRow([account.accountNumber, account.name, account.category?.name || '']);
        row.height = 24;
        row.eachCell((cell) => {
          styleCell(cell, false, row.number % 2 ? 'FFF8FAFC' : 'FFFFFFFF');
          cell.numFmt = '@';
        });
      });
    accounts.views = [{ state: 'frozen', ySplit: 1 }];
    accounts.autoFilter = 'A1:C1';
  }
  return workbook;
};

module.exports = { createTemplateWorkbook };
