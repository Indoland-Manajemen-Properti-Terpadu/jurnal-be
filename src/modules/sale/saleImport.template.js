const ExcelJS = require('exceljs');
const { definition } = require('./saleImport.columns');
const { effectiveTaxRate } = require('../tax/tax.type');

const labels = (rows, format) => rows.map(format).sort((a, b) => a.localeCompare(b, 'id'));

/** Download a fresh Indonesian workbook; reference sheets are populated from the current site. */
const createTemplate = async ({ customers, products, taxes, terms }) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(definition.sheet);
  sheet.columns = definition.columns.map((column) => ({ width: Math.max(19, column.title.length + 4) }));
  const end = definition.columns.length;
  sheet.mergeCells(1, 1, 1, end);
  sheet.getCell(1, 1).value = 'PROAPPS — TEMPLATE IMPOR FAKTUR PENJUALAN';
  sheet.getCell(1, 1).font = { bold: true, size: 15, color: { argb: 'FF053079' } };
  sheet.mergeCells(2, 1, 2, end);
  sheet.getCell(2, 1).value =
    'Isi mulai baris 6. Satu baris untuk satu produk/jasa; Nomor Faktur sama digabung menjadi satu faktur. Kolom tingkat faktur cukup di baris pertama.';
  sheet.getCell(2, 1).alignment = { wrapText: true };
  sheet.getRow(2).height = 28;
  let first = 1;
  [...new Set(definition.columns.map((column) => column.group))].forEach((group) => {
    const last = definition.columns.reduce(
      (lastIndex, column, index) => (column.group === group ? index + 1 : lastIndex),
      0
    );
    sheet.mergeCells(4, first, 4, last);
    sheet.getCell(4, first).value = group;
    first = last + 1;
  });
  definition.columns.forEach((column, index) => {
    const cell = sheet.getCell(5, index + 1);
    cell.value = `${column.title}${column.required ? ' *' : ''}`;
    [4, 5].forEach((row) => {
      const header = sheet.getCell(row, index + 1);
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF053079' } };
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.alignment = { wrapText: true, vertical: 'middle' };
    });
  });
  sheet.getRow(5).height = 32;
  sheet.views = [{ state: 'frozen', ySplit: 5 }];
  sheet.autoFilter = { from: 'A5', to: sheet.getCell(5, end).address };
  const options = workbook.addWorksheet('Referensi');
  const lists = [
    labels(customers, (item) => item.displayName),
    labels(products, (item) => item.name),
    ['Tanpa Pajak', ...labels(taxes, (item) => `${item.name} (${effectiveTaxRate(item)}%)`)],
    labels(terms, (item) => item.name),
    labels(taxes, (item) => `${item.name} (${effectiveTaxRate(item)}%)`),
  ];
  ['Pelanggan', 'Produk / Jasa', 'Pajak', 'Syarat Pembayaran', 'Pajak Kedua'].forEach((title, index) => {
    options.getCell(1, index + 1).value = title;
    options.getColumn(index + 1).width = 36;
    lists[index].forEach((name, row) => {
      options.getCell(row + 2, index + 1).value = name;
    });
  });
  const listFor = { customer: 1, product: 2, tax: 3, secondTax: 5, paymentTerm: 4 };
  Object.entries(listFor).forEach(([key, index]) => {
    const col = definition.columns.findIndex((column) => column.key === key) + 1;
    const letter = options.getCell(1, index).address.replace(/\d/g, '');
    const last = Math.max(2, lists[index - 1].length + 1);
    const rangeName = `ImportInvoice${key[0].toUpperCase()}${key.slice(1)}`;
    workbook.definedNames.add(`'Referensi'!$${letter}$2:$${letter}$${last}`, rangeName);
    sheet.dataValidations.add(`${sheet.getCell(6, col).address}:${sheet.getCell(5005, col).address}`, {
      type: 'list',
      allowBlank: key !== 'customer' && key !== 'product',
      formulae: [rangeName],
      showErrorMessage: true,
      error: 'Pilih nilai dari lembar Referensi.',
    });
  });
  [
    ['status', 'Terbit,Draf'],
    ['discountType', 'Persentase,Nominal'],
    ['isPriceIncludeTax', 'Ya,Tidak'],
    ['otherTaxBase', 'Ya,Tidak'],
  ].forEach(([key, choices]) => {
    const col = definition.columns.findIndex((column) => column.key === key) + 1;
    sheet.dataValidations.add(`${sheet.getCell(6, col).address}:${sheet.getCell(5005, col).address}`, {
      type: 'list',
      allowBlank: true,
      formulae: [`"${choices}"`],
    });
  });
  return workbook.xlsx.writeBuffer();
};

module.exports = { createTemplate };
