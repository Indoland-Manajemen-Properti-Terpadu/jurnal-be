const XLSX = require('xlsx');
const { DEFINITION } = require('../../../src/modules/purchaseRequest/purchaseRequest.import.columns');
const { inspectRows, dateOf } = require('../../../src/modules/purchaseRequest/purchaseRequest.import.rules');
const { createTemplateWorkbook } = require('../../../src/modules/purchaseRequest/purchaseRequest.import.template');
const { readRows } = require('../../../src/modules/productImport/productImport.file');

const context = {
  products: [
    { _id: 'p1', sku: 'BRG-01', name: 'Lampu', productType: 'goods', buyingInfo: { unit: 'u1' } },
    { _id: 'p2', sku: 'BRG-02', name: 'Kabel', productType: 'goods', unit: 'u1' },
    { _id: 'p3', sku: 'JSA-01', name: 'Pembersihan', productType: 'service', unit: 'u1' },
  ],
  units: [{ _id: 'u1', name: 'pcs' }],
  warehouses: [{ _id: 'w1', code: 'GDG-01', name: 'Utama', isDefault: true }],
  existing: [],
};
const row = (values = {}, rowNumber = 6) => ({
  rowNumber,
  values: {
    purpose: 'Perbaikan',
    transactionDate: '2026-12-01',
    requiredDate: '2026-12-10',
    product: 'Lampu',
    quantity: '2',
    ...values,
  },
  errors: [],
});
const inspect = (rows, ctx = context) => inspectRows(rows, ctx, '2026-12-28');
const errorsOf = (result) => result.rows.flatMap((r) => r.errors);

test('three lines group into two drafts, inherit first-line metadata, main warehouse and default units', () => {
  const result = inspect([
    row({ memo: 'Untuk lobi', iomNumber: '001', iomDate: '2026-11-30' }),
    row({ product: 'Kabel' }, 7),
    row({ purpose: 'Untuk kantor' }, 8),
  ]);
  expect(errorsOf(result)).toEqual([]);
  expect(result.groups).toHaveLength(2);
  expect(result.groups[0]).toMatchObject({
    memo: 'Untuk lobi',
    iom: { number: '001', date: '2026-11-30' },
    deliveryWarehouseId: 'w1',
  });
  expect(result.groups[0].items).toHaveLength(2);
  expect(result.groups[0].items[0]).toMatchObject({ product: 'p1', kind: 'GOODS', quantity: 2, unit: 'u1' });
});

test.each([
  [{ purpose: '' }, 'purpose'],
  [{ product: '' }, 'product'],
  [{ transactionDate: '' }, 'transactionDate'],
  [{ requiredDate: '' }, 'requiredDate'],
  [{ product: 'Unknown' }, 'product'],
  [{ unit: 'Unknown' }, 'unit'],
  [{ deliveryWarehouse: 'Unknown' }, 'deliveryWarehouse'],
  [{ transactionDate: '2026-12-29' }, 'transactionDate'],
  [{ requiredDate: '2026-11-30' }, 'requiredDate'],
  [{ iomDate: '2026-12-02' }, 'iomDate'],
  [{ transactionDate: '2026-02-30' }, 'transactionDate'],
  [{ quantity: '0.5' }, 'quantity'],
  [{ quantity: '1.000' }, 'quantity'],
  [{ quantity: '1,000' }, 'quantity'],
  [{ quantity: '1e3' }, 'quantity'],
  [{ quantity: '=SUM(1,2)' }, 'quantity'],
])('rejects invalid row %j with field and source row number', (values, field) => {
  const result = inspect([row(values, 17)]);
  expect(result.rows[0].rowNumber).toBe(17);
  expect(errorsOf(result)).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
});

test('accepts numeric Excel quantities and decimal text without thousands separators', () => {
  [1, 1000, '1000', '1.5', '1000.125'].forEach((quantity) => expect(errorsOf(inspect([row({ quantity })]))).toEqual([]));
});

test.each(['deliveryWarehouse', 'memo', 'iomNumber', 'iomDate'])('rejects conflicting %s within one request', (field) => {
  const first = { deliveryWarehouse: 'Utama', memo: 'Catatan', iomNumber: '001', iomDate: '2026-11-30' };
  const next = { deliveryWarehouse: 'Tidak ada', memo: 'Lain', iomNumber: '002', iomDate: '2026-11-29' };
  const result = inspect([row(first), row({ product: 'Kabel', [field]: next[field] }, 7)]);
  expect(errorsOf(result)).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
});

test('repeated first-line metadata is accepted when equal, including different labels of the same warehouse', () => {
  const result = inspect([
    row({ deliveryWarehouse: 'GDG-01', memo: 'Catatan' }),
    row({ product: 'Kabel', deliveryWarehouse: 'Utama', memo: 'Catatan' }, 7),
  ]);
  expect(errorsOf(result)).toEqual([]);
});

test('same product/specification twice invalidates both lines, but different specifications are accepted', () => {
  const duplicate = inspect([row({ specification: '12W' }), row({ specification: '12w' }, 7)]);
  expect(duplicate.rows.every((r) => r.errors.some((e) => e.field === 'product'))).toBe(true);
  expect(errorsOf(inspect([row({ specification: '12W' }), row({ specification: '20W' }, 7)]))).toEqual([]);
});

test('existing active request is a duplicate despite item order, cancellation permits replacement', () => {
  const source = [row(), row({ product: 'Kabel' }, 7)];
  const existing = { ...inspect(source).groups[0], status: 'SUBMITTED' };
  existing.items.reverse();
  expect(errorsOf(inspect(source, { ...context, existing: [existing] }))).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'purpose' })])
  );
  expect(errorsOf(inspect(source, { ...context, existing: [{ ...existing, status: 'CANCELLED' }] }))).toEqual([]);
});

test('ambiguous product names require a SKU-qualified choice', () => {
  const ctx = { ...context, products: [...context.products, { ...context.products[0], _id: 'p4', sku: 'BRG-04' }] };
  expect(errorsOf(inspect([row()], ctx))).not.toEqual([]);
  expect(errorsOf(inspect([row({ product: 'BRG-01 · Lampu' })], ctx))).toEqual([]);
});

test('service-only requests need no warehouse; goods require an existing default or explicit warehouse', () => {
  const ctx = { ...context, warehouses: [] };
  const service = inspect([row({ product: 'Pembersihan' })], ctx);
  expect(errorsOf(service)).toEqual([]);
  expect(service.groups[0]).toMatchObject({ deliveryWarehouseId: null, items: [{ kind: 'SERVICE' }] });
  expect(errorsOf(inspect([row()], ctx))).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'deliveryWarehouse' })])
  );
});

test('strict dates support Excel serial and DD/MM/YYYY', () => {
  expect(dateOf(46357)).toBe('2026-12-01');
  expect(dateOf('01/12/2026')).toBe('2026-12-01');
  expect(dateOf('2026-02-30')).toBeNull();
  expect(dateOf(60)).toBeNull();
});

test('downloaded workbook has current dropdowns, Indonesian headers, no price or request number, and round-trips', async () => {
  const workbook = createTemplateWorkbook(context);
  const sheet = workbook.getWorksheet(DEFINITION.sheet);
  const headers = sheet.getRow(5).values.join('|');
  expect(headers).toContain('Keperluan *');
  expect(headers).not.toMatch(/Harga|Nomor Permintaan/);
  expect(workbook.getWorksheet('Referensi Barang Jasa').getCell('A2').value).toBe('Lampu');
  expect(sheet.dataValidations.model['F6:F5005'].formulae).toBeDefined();
  const { values } = row();
  DEFINITION.columns.forEach((column, index) => {
    sheet.getCell(6, index + 1).value = values[column.key] || '';
  });
  const decoded = readRows(Buffer.from(await workbook.xlsx.writeBuffer()), 'template.xlsx', DEFINITION);
  expect(decoded[0].rowNumber).toBe(6);
  expect(errorsOf(inspect(decoded))).toEqual([]);
});

test('CSV preserves source row numbers and memo leading zeros; xlsx formulas are rejected', () => {
  const csv = Buffer.from(
    'Keperluan,Tanggal Permintaan,Dibutuhkan Pada,Barang / Jasa,Qty,Nomor Memo\nPerbaikan,2026-12-01,2026-12-10,Lampu,2,001\n'
  );
  const decoded = readRows(csv, 'data.csv', DEFINITION);
  expect(decoded[0]).toMatchObject({ rowNumber: 2, values: { iomNumber: '001' } });
  const sheet = XLSX.utils.aoa_to_sheet([
    DEFINITION.columns.map((c) => c.title),
    DEFINITION.columns.map((c) => row().values[c.key] || ''),
  ]);
  sheet.H2 = { t: 'n', f: '1+1', v: 2 };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, DEFINITION.sheet);
  const rows = readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'data.xlsx', DEFINITION);
  expect(rows[0].errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'quantity' })]));
  sheet.L1 = { t: 's', v: 'Tambahan' };
  sheet.L2 = { t: 'n', f: '1+1', v: 2 };
  sheet['!ref'] = 'A1:L2';
  const extra = readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'data.xlsx', DEFINITION);
  expect(extra[0].errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'file' })]));
});

test('5,000 rows are accepted and 5,001 rows are rejected', () => {
  const header = 'Keperluan,Tanggal Permintaan,Dibutuhkan Pada,Barang / Jasa,Qty\n';
  const line = 'Perbaikan,2026-12-01,2026-12-10,Lampu,2\n';
  expect(readRows(Buffer.from(header + line.repeat(5000)), 'data.csv', DEFINITION)).toHaveLength(5000);
  expect(() => readRows(Buffer.from(header + line.repeat(5001)), 'data.csv', DEFINITION)).toThrow('5000');
});

test('all five import worksheet tabs match prototype structure and reference metadata', () => {
  const workbook = createTemplateWorkbook(context, new Date('2026-11-18T00:00:00Z'));
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
    'Template Permintaan',
    'Petunjuk Pengisian',
    'Referensi Gudang',
    'Referensi Barang Jasa',
    'Referensi Satuan',
  ]);
  const sheet = workbook.worksheets[0];
  expect(sheet.columns.map((column) => column.width)).toEqual([34, 24, 24, 34, 36, 34, 34, 14, 18, 24, 24]);
  expect(sheet.getCell('A1').value).toBe('PROAPPS — TEMPLATE IMPOR PERMINTAAN PEMBELIAN');
  expect(sheet.getCell('A4').value).toBe('LANGKAH 1: INFORMASI PERMINTAAN');
  expect(sheet.getCell('F4').value).toBe('LANGKAH 2: BARANG ATAU JASA');
  expect(sheet.getCell('J4').value).toBe('LANGKAH 3: MEMO (OPSIONAL)');
  expect(sheet.getCell('B5').value).toBe('Tanggal Permintaan * (DD/MM/YYYY)');
  expect(sheet.getCell('F4').fill.fgColor.argb).toBe('FF0284C7');
  expect(sheet.getCell('H6').numFmt).toBe('#,##0.00');
  expect(sheet.rowCount).toBe(105);
  expect(sheet.views[0]).toMatchObject({ xSplit: 1, ySplit: 5 });
  expect(workbook.getWorksheet('Referensi Barang Jasa').getRow(1).values.slice(1)).toEqual([
    'Barang / Jasa',
    'Jenis',
    'Satuan Bawaan',
  ]);
  expect(workbook.getWorksheet('Referensi Barang Jasa').getRow(2).values.slice(1)).toEqual(['Lampu', 'Barang', 'pcs']);
  expect(workbook.getWorksheet('Referensi Gudang').getCell('A1').value).toBe('Lokasi Kirim');
  expect(workbook.getWorksheet('Petunjuk Pengisian').columns.map((column) => column.width)).toEqual([27, 96, 35]);
});
