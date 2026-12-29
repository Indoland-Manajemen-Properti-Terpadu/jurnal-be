const ExcelJS = require('exceljs');
const { parse, template } = require('../../../src/modules/stock/opening.file');
const { formatDefaultNumber } = require('../../../src/modules/purchase/purchaseNumber.format');

const options = {
  precision: 3,
  warehouses: [
    { _id: 'w1', name: 'Utama', code: 'GA' },
    { _id: 'w2', name: 'Cadangan', code: 'GB' },
  ],
  products: [
    { _id: 'p1', name: 'Kertas', sku: 'K1', unit: { name: 'rim' } },
    { _id: 'p2', name: 'Tinta', sku: 'T1' },
  ],
};
const csv = (rows) =>
  parse(Buffer.from(['Tanggal;Gudang;Produk;Jumlah;Harga per Satuan', ...rows].join('\n')), 'data.csv', options);
test('groups by date and warehouse, resolves SKU and names', () => {
  const parsed = csv(['2026-01-01;GA;K1;1;25', '01/01/2026;Utama;Tinta;3;1.5', '2026-01-01;GB;K1;1;25']);
  expect(parsed.groups.map((g) => g.lines.length)).toEqual([2, 1]);
  expect(parsed.rows.every((r) => !r.errors.length)).toBe(true);
  expect(formatDefaultNumber('stockOpening', '2026', '01', 1)).toBe('SA/2026/01/0001');
});
test.each(['', '0', '-1', '1,000', '1.000', '=1+2'])('invalid quantity %s', (value) => {
  expect(csv([`2026-01-01;GA;K1;${value};25`]).rows[0].errors.length).toBeGreaterThan(0);
});
test('same product and warehouse on different dates is still a duplicate', () => {
  expect(csv(['2026-01-01;GA;K1;1;25', '2026-01-02;GA;Kertas;2;10']).rows[1].errors).toHaveLength(1);
});
test('template round trip rejects formula even with cached result', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await template(options));
  expect(book.worksheets).toHaveLength(4);
  const sheet = book.worksheets[0];
  sheet.addRow(['2026-01-01', 'GA', 'K1', { formula: '1+1', result: 2 }, 20]);
  expect(parse(await book.xlsx.writeBuffer(), 'stok.xlsx', options).rows[0].errors[0].message).toMatch(/rumus/);
});
