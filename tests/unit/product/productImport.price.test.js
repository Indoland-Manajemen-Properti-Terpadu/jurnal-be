const { DEFINITIONS } = require('../../../src/modules/productImport/productImport.columns');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { inspectRows } = require('../../../src/modules/productImport/productImport.rules');
const { createTemplateWorkbook } = require('../../../src/modules/productImport/productImport.template');
const { context, validValues } = require('./import.fixtures');

const valuesWithPrice = (field, price) => ({
  ...validValues('PRODUCT'),
  ...(field === 'salesPrice' && {
    isSold: 'Ya',
    salesUnit: 'PCS',
    salesAccount: '4-10001',
    accountReceivable: '1-20001',
  }),
  [field]: price,
});
const inspect = (rows) => inspectRows('PRODUCT', DEFINITIONS.PRODUCT, rows, context, 4);

test.each(['salesPrice', 'purchasePrice'])(
  '%s rejects ambiguous prices read from CSV without changing the displayed input',
  (field) => {
    ['10.000', '1.000', '125.500', '1.000.000', '01.000'].forEach((price) => {
      const values = valuesWithPrice(field, price);
      const keys = Object.keys(values);
      const source = `${keys.join(';')}\n${keys.map((key) => values[key]).join(';')}`;
      const [result] = inspect(readRows(Buffer.from(source), 'products.csv', DEFINITIONS.PRODUCT));
      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field, message: expect.stringContaining('tanpa pemisah ribuan') }),
        ])
      );
      expect(result.values[field]).toBe(price);
    });
  }
);

test.each(['salesPrice', 'purchasePrice'])(
  '%s distinguishes text from numeric XLSX cells even with thousands/decimal formatting',
  async (field) => {
    const workbook = createTemplateWorkbook(DEFINITIONS.PRODUCT, context, 3);
    const sheet = workbook.getWorksheet(DEFINITIONS.PRODUCT.sheet);
    const cases = [
      { price: '10.000', valid: false },
      { price: 10000, valid: true, format: '#,##0' },
      { price: 10, valid: true, format: '0.000' },
      { price: 10.125, valid: true, format: '0.000' },
    ];
    cases.forEach(({ price, format }, row) => {
      const values = { ...valuesWithPrice(field, price), name: `Produk ${row + 1}` };
      DEFINITIONS.PRODUCT.columns.forEach((column, index) => {
        if (values[column.key] !== undefined) sheet.getCell(row + 6, index + 1).value = values[column.key];
        if (column.key === field && format) sheet.getCell(row + 6, index + 1).numFmt = format;
      });
    });
    const rows = readRows(await workbook.xlsx.writeBuffer(), 'products.xlsx', DEFINITIONS.PRODUCT);
    const results = inspect(rows);
    expect(results.map((result) => !result.errors.length)).toEqual(cases.map((item) => item.valid));
    expect(results[0].values[field]).toBe('10.000');
    const path = field === 'salesPrice' ? 'sellingInfo' : 'buyingInfo';
    expect(results.slice(1).map((result) => result.payload[path].unitPrice)).toEqual([10000, 10, 10.125]);
  }
);

test.each(['salesPrice', 'purchasePrice'])('%s retains ungrouped integers and unambiguous decimal input', (field) => {
  ['10000', '10000.50', '12.50', '0.125', '1000.125', '12.34567'].forEach((price) => {
    const [result] = inspect([{ rowNumber: 6, values: valuesWithPrice(field, price), errors: [] }]);
    expect(result.errors).toEqual([]);
    expect(result.payload[field === 'salesPrice' ? 'sellingInfo' : 'buyingInfo'].unitPrice).toBe(Number(price));
  });
});

test('salesPrice rejected for its format does not also report it as empty', () => {
  ['10.000', '10.000,50', 'Rp 10000', '-5'].forEach((price) => {
    const [result] = inspect([{ rowNumber: 6, values: valuesWithPrice('salesPrice', price), errors: [] }]);
    const messages = result.errors.filter((error) => error.field === 'salesPrice').map((error) => error.message);
    expect(messages).toHaveLength(1);
    expect(messages[0]).not.toContain('Wajib diisi');
  });
});

test('salesPrice explains empty and zero values separately when Dijual = Ya', () => {
  const messages = (price) =>
    inspect([{ rowNumber: 6, values: valuesWithPrice('salesPrice', price), errors: [] }])[0]
      .errors.filter((error) => error.field === 'salesPrice')
      .map((error) => error.message);
  expect(messages('')).toEqual(['Wajib diisi bila Dijual = Ya.']);
  expect(messages('0')).toEqual(['Harga Jual harus lebih dari 0 bila Dijual = Ya.']);
});
