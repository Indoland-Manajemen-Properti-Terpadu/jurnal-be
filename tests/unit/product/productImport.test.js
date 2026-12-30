const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { DEFINITIONS, referenceOptions } = require('../../../src/modules/productImport/productImport.columns');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { inspectRows } = require('../../../src/modules/productImport/productImport.rules');
const { createTemplateWorkbook } = require('../../../src/modules/productImport/productImport.template');

const { id, context, validValues } = require('./import.fixtures');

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
  const valid = validValues(kind, 'Data baru');
  definition.columns.forEach((column, index) => {
    if (valid[column.key]) sheet.getCell(8, index + 1).value = valid[column.key];
  });
  const rows = readRows(await saved.xlsx.writeBuffer(), 'import.xlsx', definition);
  expect(rows).toHaveLength(1);
  expect(rows[0].rowNumber).toBe(8);
  expect(inspectRows(kind, definition, rows, context, 3)[0].errors).toEqual([]);
});

test('product template has site reference choices, typed account options and configurable money format', async () => {
  const workbook = createTemplateWorkbook(DEFINITIONS.PRODUCT, context, 3);
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = saved.getWorksheet('Template Produk');
  expect(sheet.getCell('I6').numFmt).toBe('#,##0.000');
  expect(sheet.getCell('D5005').dataValidation).toMatchObject({ type: 'list', errorStyle: 'stop' });
  expect(sheet.getCell('J6').dataValidation.formulae).toEqual(['ImportOptions10']);
  // Tag boleh lebih dari satu dan boleh baru, jadi tanpa dropdown.
  expect(sheet.getCell('G5').value).toBe('Tag');
  expect(sheet.getCell('G6').dataValidation).toBeFalsy();
  expect(saved.worksheets.map((item) => item.name)).toEqual([
    'Template Produk',
    'Petunjuk Pengisian',
    'Referensi Kategori',
    'Referensi Tag',
    'Referensi Satuan',
    'Referensi Pajak',
    'Referensi Akun',
  ]);
  expect(saved.getWorksheet('Referensi Akun').getCell('A2').value).toBe('4-10001 · Penjualan');
  expect(saved.getWorksheet('Referensi Satuan').getRow(1).values.slice(1)).toEqual(['Nama Satuan', 'Deskripsi']);
  expect(saved.getWorksheet('Petunjuk Pengisian').getColumn(8).hidden).toBe(true);
});

test('resolves references from names and account numbers while retaining raw prices for saving', () => {
  const result = inspect({
    name: 'Listrik',
    sku: '001A',
    productType: 'Jasa',
    productCategory: 'utility',
    purchaseUnit: 'PCS',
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
    unit: null,
    buyingInfo: { unit: id(2), isPurchased: true, purchaseTax: id(3), purchaseAccount: id(4), unitPrice: 12.34567 },
  });
  expect(result.values.purchasePrice).toBe(12.346);
});

test('product tags take names like the form: existing spelling kept, new names allowed, duplicates dropped', () => {
  const result = inspect({ ...validValues('PRODUCT', 'Bertag'), tags: 'proyek a, Tag Baru, PROYEK A,, Lantai 3' });
  expect(result.errors).toEqual([]);
  expect(result.payload.tags).toEqual(['Proyek A', 'Tag Baru', 'Lantai 3']);
  expect(result.values.tags).toBe('Proyek A, Tag Baru, Lantai 3');
  expect(inspect({ ...validValues('PRODUCT', 'Tanpa tag') }).payload.tags).toEqual([]);
  expect(inspect({ ...validValues('PRODUCT', 'X'), tags: 'x'.repeat(41) }).errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'tags' })])
  );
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
  expect(inspect({ name: 'A', unit: 'PCS' }, { units: duplicateUnits }).errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'unit', message: expect.stringContaining('tidak unik') })])
  );
  expect(
    inspect(
      { name: 'A', productCategory: 'Utility' },
      { categories: [{ ...context.categories[0], isActive: false }] }
    ).errors.some((error) => error.field === 'productCategory')
  ).toBe(true);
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
  const source = `\uFEFFSKU${delimiter}Product Name${delimiter}Kategori${delimiter}Jenis\n\n00123${delimiter}"Café, listrik"${delimiter}Utility${delimiter}Barang\n`;
  const rows = readRows(Buffer.from(source), 'products.csv', DEFINITIONS.PRODUCT);
  expect(rows[0]).toMatchObject({ rowNumber: 3, values: { sku: '00123', name: 'Café, listrik' } });
});

test('rejects formulas, repeated headers, missing headers, corrupt files and excessive rows', () => {
  const encode = (rows) => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Import');
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  };
  const rows = readRows(
    encode([
      ['Product Name', 'Kategori', 'Jenis'],
      [{ f: '1+1', v: 2, t: 'n' }, 'Utility', 'Barang'],
    ]),
    'x.xlsx',
    DEFINITIONS.PRODUCT
  );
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
    readRows(
      encode([['Product Name', 'Kategori', 'Jenis'], ...Array.from({ length: 5001 }, () => ['A', 'Utility', 'Barang'])]),
      'x.xlsx',
      DEFINITIONS.PRODUCT
    )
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
  workbook.removeWorksheet('Template Produk');
  const bytes = await workbook.xlsx.writeBuffer();
  expect(() => readRows(bytes, 'references.xlsx', DEFINITIONS.PRODUCT)).toThrow('belum berisi');
});

test('product conditional requirements, separate units and base-unit fallback follow PRO-186', () => {
  const valid = validValues('PRODUCT');
  const result = inspect({
    ...valid,
    description: 'Barang teknik',
    isSold: 'Ya',
    salesPrice: '125.12345',
    salesUnit: 'PCS',
    salesAccount: '4-10001 · Penjualan',
    accountReceivable: '1-20001',
  });
  expect(result.errors).toEqual([]);
  expect(result.payload).toMatchObject({
    description: 'Barang teknik',
    unit: id(12),
    buyingInfo: { unit: id(12), unitPrice: 0 },
    sellingInfo: { unit: id(2), unitPrice: 125.12345 },
    inventoryInfo: { isTracked: true },
  });
  [
    ['purchaseUnit', ''],
    ['purchaseAccount', ''],
    ['inventoryAccount', ''],
    ['isPurchased', 'Tidak'],
  ].forEach(([field, value]) => expect(inspect({ ...valid, [field]: value }).errors.length).toBeGreaterThan(0));
  expect(inspect({ ...valid, isTracked: 'Tidak', inventoryAccount: '' }).errors).toEqual([]);
  expect(
    inspect({
      name: 'X',
      productType: 'Jasa',
      productCategory: 'Utility',
      isPurchased: 'Ya',
      purchaseUnit: 'PCS',
      purchaseAccount: '6-10001',
      salesTax: 'PPN 11%',
    }).errors
  ).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'salesTax' })]));
});

test('warehouse codes reserve all explicit batch codes and only one main warehouse is accepted', () => {
  const rows = [row({ name: 'Auto' }), row({ name: 'Explicit', code: 'gdg-010' }, 7)];
  const results = inspectRows('WAREHOUSE', DEFINITIONS.WAREHOUSE, rows, context, 2);
  expect(results.map((item) => item.errors)).toEqual([[], []]);
  expect(results.map((item) => item.payload.code)).toEqual(['GDG-011', 'GDG-010']);
  const invalid = inspectRows(
    'WAREHOUSE',
    DEFINITIONS.WAREHOUSE,
    [row({ name: 'A', isDefault: 'Ya' }), row({ name: 'B', isDefault: 'Ya' })],
    context,
    2
  );
  invalid.forEach((item) =>
    expect(item.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'isDefault' })]))
  );
});

test('contact references, multiple types/groups, address inference and zero-prefixed text survive XLSX/CSV', async () => {
  const values = {
    ...validValues('CONTACT', 'CV Baru'),
    contactType: 'Pelanggan, Pemasok / Vendor',
    contactGroups: 'Vendor',
    mobile: '0812-3456-7890',
    npwp: '00.123.456.7-801.200',
    bankName: 'BCA',
    bankNumber: '00123456',
    bankHolder: 'CV Baru',
    billingCity: 'Kota Bandung',
    billingZip: '00123',
    termDays: '0',
    arAccount: '1-20001',
  };
  const definition = DEFINITIONS.CONTACT;
  const workbook = createTemplateWorkbook(definition, context, 0);
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
    'Template Kontak',
    'Petunjuk Pengisian',
    'Referensi Tipe',
    'Referensi Grup',
    'Referensi Wilayah',
    'Referensi Bank',
    'Referensi Akun',
  ]);
  expect(workbook.getWorksheet(definition.sheet).getCell('B6').dataValidation?.type).toBeUndefined();
  definition.columns.forEach((column, index) => {
    if (values[column.key]) workbook.getWorksheet(definition.sheet).getCell(6, index + 1).value = values[column.key];
  });
  const loaded = readRows(await workbook.xlsx.writeBuffer(), 'contacts.xlsx', definition);
  const result = inspectRows('CONTACT', definition, loaded, context, 0)[0];
  expect(result.errors).toEqual([]);
  expect(result.payload).toMatchObject({
    contactType: ['Pelanggan', 'Supplier'],
    contactGroups: [id(11)],
    phones: { mobile: '081234567890' },
    npwp: '001234567801200',
    addresses: {
      billing: { detail: { province: 'Jawa Barat', city: 'Kota Bandung', zipCode: '00123' } },
      shipping: { isSameAsBilling: true, detail: { zipCode: '00123' } },
    },
    bankAccounts: [{ accountNumber: '00123456' }],
    mappingAccount: { defaultPaymentTerm: 0, arAccount: id(9) },
  });
  const csvSource =
    'Nama Tampilan;Tipe Kontak;Email Utama;No. Handphone;NPWP;Kode Pos;Nomor Rekening;Nama Bank;Atas Nama\nCSV;Pelanggan;csv@example.com;00123;012345678901234;00123;00123;BCA;CSV';
  const csvResult = inspectRows(
    'CONTACT',
    definition,
    readRows(Buffer.from(csvSource), 'contacts.csv', definition),
    context,
    2
  )[0];
  expect(csvResult.errors).toEqual([]);
  expect(csvResult.payload.bankAccounts[0].accountNumber).toBe('00123');
  expect(csvResult.payload.phones.mobile).toBe('00123');
});

test('contact name/email pairing, regions, accounts and incomplete bank details are checked before saving', () => {
  const definition = DEFINITIONS.CONTACT;
  const valid = validValues('CONTACT', 'Nama');
  const ctx = { ...context, existing: [{ displayName: 'NAMA', emails: ['other@example.com', valid.email] }] };
  expect(inspectRows('CONTACT', definition, [row(valid)], ctx, 2)[0].errors.some((error) => error.field === 'email')).toBe(
    true
  );
  expect(inspectRows('CONTACT', definition, [row({ ...valid, email: 'new@example.com' })], ctx, 2)[0].errors).toEqual([]);
  [
    ['email', 'invalid'],
    ['billingCity', 'Kota lain'],
    ['bankNumber', '00123'],
    ['arAccount', '6-10001'],
    ['termDays', '366'],
    ['identityNumber', '123'],
  ].forEach(([field, value]) =>
    expect(
      inspectRows('CONTACT', definition, [row({ ...valid, [field]: value })], context, 2)[0].errors.length
    ).toBeGreaterThan(0)
  );
  expect(
    inspectRows(
      'CONTACT',
      definition,
      [row({ ...valid, billingCity: 'Kota Bandung', billingProvince: 'Bali' })],
      context,
      2
    )[0].errors.some((error) => error.field === 'billingCity')
  ).toBe(true);
  expect(
    inspectRows('CONTACT', definition, [row(valid)], { ...context, defaults: { arAccount: id(7) } }, 2)[0].errors.some(
      (error) => error.field === 'arAccount'
    )
  ).toBe(true);
});

test('PRO-72 retest: NPWP follows the form rule and errors name template columns, not API keys', () => {
  const definition = DEFINITIONS.CONTACT;
  const valid = validValues('CONTACT', 'Nama');
  const errorsOf = (values) => inspectRows('CONTACT', definition, [row({ ...valid, ...values })], context, 2)[0].errors;
  ['1234567890', '12345678901234567'].forEach((npwp) =>
    expect(errorsOf({ npwp })).toEqual([{ field: 'npwp', message: 'NPWP harus 15 atau 16 digit angka.' }])
  );
  expect(errorsOf({ npwp: '01.234.567.8-901.000' })).toEqual([]);
  expect(errorsOf({ npwp: '0123456789012345' })).toEqual([]);

  const term = errorsOf({ termDays: 'abc' });
  expect([...new Set(term.map((error) => error.field))]).toEqual(['termDays']);
  term.forEach((error) => expect(error.message).not.toMatch(/mappingAccount|defaultPaymentTerm|harus berupa angka/));

  const bank = errorsOf({ bankName: 'BCA', bankNumber: '', bankHolder: 'Nama' });
  expect(bank).toEqual([{ field: 'bankNumber', message: 'Nomor rekening wajib diisi.' }]);
  errorsOf({ bankName: 'BCA' }).forEach((error) => expect(error.message).not.toMatch(/bankAccounts|Rekening \d+:/));
});

test('PRO-72 retest: template hints describe unlimited digit columns in plain words', async () => {
  const workbook = createTemplateWorkbook(DEFINITIONS.CONTACT, context, 2);
  const guide = workbook.getWorksheet('Petunjuk Pengisian');
  const texts = [];
  guide.eachRow((r) => texts.push(String(r.getCell(2).value || '')));
  expect(texts.join('\n')).not.toMatch(/tanpa batas digit/);
  expect(texts.some((t) => t.startsWith('Opsional. 15 atau 16 digit angka'))).toBe(true);
});
