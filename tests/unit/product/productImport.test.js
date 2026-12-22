const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { DEFINITIONS, referenceOptions } = require('../../../src/modules/productImport/productImport.columns');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { inspectRows } = require('../../../src/modules/productImport/productImport.rules');
const { createTemplateWorkbook } = require('../../../src/modules/productImport/productImport.template');

const id = (number) => String(number).padStart(24, '0');
const context = {
  existing: [],
  categories: [{ _id: id(1), name: 'Utility' }],
  units: [{ _id: id(2), name: 'PCS' }],
  taxes: [{ _id: id(3), name: 'PPN 11%' }],
  accounts: [
    { _id: id(4), accountNumber: '6-10001', name: 'Biaya', category: { categoryID: 'BOP', name: 'Beban' } },
    { _id: id(5), accountNumber: '4-10001', name: 'Penjualan', category: { categoryID: 'PDP', name: 'Pendapatan' } },
    { _id: id(6), accountNumber: '1-30001', name: 'Persediaan', category: { categoryID: 'PSD', name: 'Persediaan' } },
    { _id: id(7), accountNumber: '1-10001', name: 'Head', subAccount: [id(8)], category: { categoryID: 'BOP' } },
    { _id: id(8), accountNumber: '6-10002', name: 'Arsip', isArchived: true, category: { categoryID: 'BOP' } },
  ],
};
const row = (values, rowNumber = 6) => ({ values, rowNumber, errors: [] });
const inspect = (values, overrides = {}) =>
  inspectRows('PRODUCT', DEFINITIONS.PRODUCT, [row(values)], { ...context, ...overrides }, 3)[0];

test.each(Object.keys(DEFINITIONS))('%s template remains blank and round-trips a real populated Excel row', async (kind) => {
  const definition = DEFINITIONS[kind];
  const workbook = createTemplateWorkbook(definition, context, 3);
  const bytes = await workbook.xlsx.writeBuffer();
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(bytes);
  const sheet = saved.getWorksheet(definition.sheet);
  expect(sheet.getCell('A1').font).toMatchObject({ name: 'Calibri', size: 14, bold: true });
  expect(sheet.getCell('A6').value).toBeNull();
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
  expect(() => readRows(bytes, 'import.xlsx', definition)).toThrow('belum berisi');
  sheet.getCell('A8').value = 'Data baru';
  const rows = readRows(await saved.xlsx.writeBuffer(), 'import.xlsx', definition);
  expect(rows).toHaveLength(1);
  expect(rows[0].rowNumber).toBe(8);
  expect(inspectRows(kind, definition, rows, context, 3)[0].errors).toEqual([]);
});

test('product template has site reference choices, typed account options and configurable money format', async () => {
  const workbook = createTemplateWorkbook(DEFINITIONS.PRODUCT, context, 3);
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = saved.getWorksheet('Product Template');
  expect(sheet.getCell('H6').numFmt).toBe('#,##0.000');
  expect(sheet.getCell('D5005').dataValidation).toMatchObject({ type: 'list', errorStyle: 'stop' });
  expect(sheet.getCell('I6').dataValidation.formulae).toEqual(['ImportOptions9']);
  const reference = saved.getWorksheet('Account References');
  expect(reference.getColumn(1).values.slice(2)).toEqual(['6-10001', '4-10001', '1-30001']);
  expect(saved.getWorksheet('Tax Reference')).toBeUndefined();
  expect(saved.getWorksheet('Reference & Options Guide').getColumn(8).hidden).toBe(true);
});

test('resolves references from names and account numbers while retaining raw prices for saving', () => {
  const result = inspect({
    name: 'Listrik',
    sku: '001A',
    productType: 'Jasa',
    productCategory: 'utility',
    unit: 'PCS',
    purchaseTax: 'PPN 11%',
    purchaseAccount: '6-10001',
    purchasePrice: '12.34567',
    isPurchased: 'Ya',
  });
  expect(result.errors).toEqual([]);
  expect(result.payload).toMatchObject({
    name: 'Listrik',
    sku: '001A',
    productType: 'service',
    productCategory: id(1),
    unit: id(2),
    buyingInfo: { isPurchased: true, purchaseTax: id(3), purchaseAccount: id(4), unitPrice: 12.34567 },
  });
  expect(result.values.purchasePrice).toBe(12.346);
});

test.each([
  ['name', ''],
  ['isSold', 'mungkin'],
  ['productType', 'lain'],
  ['salesPrice', '-1'],
  ['purchasePrice', '1,000'],
  ['purchasePrice', '1e3'],
  ['purchasePrice', '1000000000000'],
  ['unit', 'Unknown'],
  ['productCategory', 'Unknown'],
  ['salesTax', 'Pajak site lain'],
  ['purchaseAccount', '1-10001'],
  ['purchaseAccount', '6-10002'],
  ['salesAccount', '6-10001'],
  ['inventoryAccount', '4-10001'],
  ['minStock', '-1'],
  ['sku', 'x'.repeat(101)],
])('rejects invalid %s=%s', (field, value) => {
  expect(inspect({ name: 'Produk baru', [field]: value }).errors.some((error) => error.field === field)).toBe(true);
});

test('rejects inventory tracking for services and ambiguous or inactive references', () => {
  expect(inspect({ name: 'Jasa', productType: 'Jasa', isTracked: 'Ya' }).errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'isTracked' })])
  );
  const duplicateUnits = [...context.units, { _id: id(9), name: 'pcs' }];
  expect(inspect({ name: 'A', unit: 'PCS' }, { units: duplicateUnits }).errors[0].message).toContain('tidak unik');
  expect(
    inspect({ name: 'A', productCategory: 'Utility' }, { categories: [{ ...context.categories[0], isActive: false }] })
      .errors[0].field
  ).toBe('productCategory');
});

test('flags every duplicate name/SKU within a file and current-site database', () => {
  const rows = [row({ name: ' Produk ', sku: '001A' }), row({ name: 'produk', sku: '001a' }, 7)];
  const results = inspectRows(
    'PRODUCT',
    DEFINITIONS.PRODUCT,
    rows,
    { ...context, existing: [{ name: 'PRODUK', sku: '001a' }] },
    0
  );
  results.forEach((result) => {
    expect(result.errors.filter((error) => error.field === 'name')).toHaveLength(2);
    expect(result.errors.filter((error) => error.field === 'sku')).toHaveLength(2);
  });
});

test.each([',', ';'])('CSV %s delimiter preserves codes, accents, blank rows and header order', (delimiter) => {
  const source = `\uFEFFSKU${delimiter}Product Name\n\n00123${delimiter}"Café, listrik"\n`;
  const rows = readRows(Buffer.from(source), 'products.csv', DEFINITIONS.PRODUCT);
  expect(rows[0]).toMatchObject({ rowNumber: 3, values: { sku: '00123', name: 'Café, listrik' } });
});

test('rejects formulas, repeated headers, missing headers, corrupt files and excessive rows', () => {
  const encode = (rows) => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Import');
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  };
  const rows = readRows(encode([['Product Name'], [{ f: '1+1', v: 2, t: 'n' }]]), 'x.xlsx', DEFINITIONS.PRODUCT);
  expect(rows[0].errors[0].field).toBe('name');
  expect(() =>
    readRows(
      encode([
        ['Product Name', 'Nama Produk'],
        ['A', 'B'],
      ]),
      'x.xlsx',
      DEFINITIONS.PRODUCT
    )
  ).toThrow('Kolom ganda');
  expect(() => readRows(Buffer.from('Wrong\nA\n'), 'x.csv', DEFINITIONS.PRODUCT)).toThrow('Header');
  expect(() => readRows(Buffer.from([0xff]), 'x.csv', DEFINITIONS.PRODUCT)).toThrow('CSV UTF-8');
  expect(() =>
    readRows(encode([['Product Name'], ...Array.from({ length: 5001 }, () => ['A'])]), 'x.xlsx', DEFINITIONS.PRODUCT)
  ).toThrow('5000');
});

test('category and unit reference options never contain inactive or deleted items', () => {
  expect(referenceOptions({ source: 'units' }, { units: [{ name: 'A', deleted: true }] })).toEqual([]);
  const result = inspectRows(
    'PRODUCT_CATEGORY',
    DEFINITIONS.PRODUCT_CATEGORY,
    [row({ name: 'Kategori' })],
    { existing: [] },
    3
  );
  expect(result[0].payload.isActive).toBe(true);
});

test('reference-only workbooks cannot be mistaken for an input sheet', async () => {
  const workbook = createTemplateWorkbook(DEFINITIONS.PRODUCT, context, 3);
  workbook.removeWorksheet('Product Template');
  const bytes = await workbook.xlsx.writeBuffer();
  expect(() => readRows(bytes, 'references.xlsx', DEFINITIONS.PRODUCT)).toThrow('belum berisi');
});
