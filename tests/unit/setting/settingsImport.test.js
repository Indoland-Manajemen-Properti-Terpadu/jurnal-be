const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { specOf, definitionOf, inspectRows } = require('../../../src/modules/settingsImport/settingsImport.rules');
const { createWorkbook } = require('../../../src/modules/settingsImport/settingsImport.template');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { snapshotOf } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');

const context = {
  existing: [],
  accounts: [
    { _id: 'bank', accountNumber: '1-10001', name: 'Bank', category: { categoryID: 'KB' } },
    { _id: 'fee', accountNumber: '8-10002', name: 'Admin', category: { categoryID: 'BOP' } },
    { _id: 'tax', accountNumber: '2-50006', name: 'Pajak', category: { categoryID: 'AP' } },
    { _id: 'head', accountNumber: '1-00000', name: 'Induk', category: { categoryID: 'KB' }, subAccount: ['bank'] },
    { _id: 'old', accountNumber: '1-10002', name: 'Arsip', category: { categoryID: 'KB' }, isArchived: true },
  ],
};
const good = {
  PAYMENT_TERM: { label: 'Bayar akhir', scope: 'Barang (PO)', split: 'Sekali tagih', dueDays: '14' },
  PAYMENT_METHOD: { name: 'Transfer Mandiri', account: '1-10001', fee: '2500', feeAccount: '8-10002' },
  TAX: { name: 'PPN contoh', rate: '12', effect: 'Menambah tagihan', dpp: '11/12', salesAccount: '2-50006' },
  NUMBER_FORMAT: { type: 'Faktur penjualan', prefix: 'INV/', suffix: '/26', start: '150' },
};
const check = (kind, values = {}, references = context) =>
  inspectRows(kind, [{ rowNumber: 6, values: { ...good[kind], ...values }, errors: [] }], references)[0];

test.each(Object.keys(good))('%s resolves the prototype values to the normal model', (kind) => {
  expect(check(kind).errors).toEqual([]);
  expect(check(kind).payload).toBeTruthy();
});

test('payment accounts resolve by code, head/archive/wrong category/other site codes are rejected per row', () => {
  expect(check('PAYMENT_METHOD').payload).toMatchObject({ defaultAccount: 'bank', feeAccount: 'fee', adminFee: 2500 });
  ['1-00000', '1-10002', '2-50006', '9-99999'].forEach((account) => {
    expect(check('PAYMENT_METHOD', { account }).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'account' })])
    );
  });
  expect(check('TAX', { salesAccount: '1-10001' }).errors.length).toBeGreaterThan(0);
});

test('tax stores effective impact and rational DPP, with full price when DPP is empty', () => {
  expect(check('TAX').payload).toMatchObject({
    taxType: 'ppn',
    rate: 12,
    dppNumerator: 11,
    dppDenominator: 12,
    purchaseImpact: 'add',
    salesAccount: 'tax',
  });
  expect(check('TAX', { name: 'PPh 23', effect: 'Memotong tagihan', dpp: '' }).payload).toMatchObject({
    taxType: 'other',
    purchaseImpact: 'deduct',
    dppNumerator: 1,
    dppDenominator: 1,
  });
});

test.each(['0/12', '1/0', '13/12', '11', '-1/12', '1.5/2'])('DPP %s is rejected', (dpp) => {
  expect(check('TAX', { dpp }).errors.length).toBeGreaterThan(0);
});

test('number format starts at the requested counter and optional values use the documented defaults', () => {
  expect(check('NUMBER_FORMAT').payload).toMatchObject({
    type: 'invoice',
    currentNumber: 150,
    startNumber: 150,
    status: 'active',
  });
  expect(check('NUMBER_FORMAT', { start: '', active: 'Tidak' }).payload).toMatchObject({
    startNumber: 1,
    currentNumber: 1,
    status: 'inactive',
  });
  expect(
    check('NUMBER_FORMAT', {}, { ...context, existing: [{ type: 'invoice', prefix: 'OLD/', suffix: '' }] }).errors.length
  ).toBeGreaterThan(0);
  expect(
    check('NUMBER_FORMAT', {}, { ...context, existing: [{ type: 'bill', prefix: 'INV/', suffix: '/26' }] }).errors.length
  ).toBeGreaterThan(0);
});

test('names reject existing and repeated values ignoring letter case', () => {
  expect(check('TAX', {}, { ...context, existing: [{ name: 'ppn CONTOH' }] }).errors.length).toBeGreaterThan(0);
  const rows = inspectRows(
    'PAYMENT_METHOD',
    [
      { rowNumber: 6, values: good.PAYMENT_METHOD },
      { rowNumber: 9, values: { ...good.PAYMENT_METHOD, name: 'TRANSFER MANDIRI' } },
    ],
    context
  );
  expect(rows[1].errors[0].message).toMatch(/baris 6/);
  expect(check('PAYMENT_METHOD', { name: 'kredit pelanggan' }).errors.length).toBeGreaterThan(0);
});

test.each([
  ['PAYMENT_METHOD', 'fee', '-1'],
  ['PAYMENT_METHOD', 'fee', '1000000001'],
  ['PAYMENT_METHOD', 'fee', 'Rp 2500'],
  ['PAYMENT_METHOD', 'fee', '2.500.000'],
  ['TAX', 'rate', '100.0001'],
  ['TAX', 'rate', '-1'],
  ['TAX', 'rate', '1.12345'],
  ['TAX', 'effect', 'other'],
  ['PAYMENT_TERM', 'dueDays', '181'],
  ['PAYMENT_TERM', 'dueDays', '-1'],
  ['NUMBER_FORMAT', 'start', '0'],
  ['NUMBER_FORMAT', 'start', '1.5'],
])('%s rejects invalid %s = %s', (kind, field, value) => {
  expect(check(kind, { [field]: value }).errors.length).toBeGreaterThan(0);
});

test.each(['2.500', '2,500', '10.000', '1.000', '1,000'])(
  'textual thousands pattern %s is rejected for money and document counters',
  (value) => {
    expect(check('PAYMENT_METHOD', { fee: value }).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'fee' })])
    );
    expect(check('NUMBER_FORMAT', { start: value }).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'start' })])
    );
  }
);

test('CSV and text Excel cells preserve the thousands-pattern rejection; ordinary decimals stay valid', () => {
  const spec = specOf('PAYMENT_METHOD', context);
  const csv = readRows(Buffer.from('Nama Metode Pembayaran;Biaya Admin\nTunai;2.500\n'), 'data.csv', definitionOf(spec));
  expect(inspectRows('PAYMENT_METHOD', csv, context)[0].errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'fee' })])
  );
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Nama Metode Pembayaran', 'Biaya Admin'],
    ['Tunai', '2,500'],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Template Metode');
  const excel = readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'data.xlsx', definitionOf(spec));
  expect(inspectRows('PAYMENT_METHOD', excel, context)[0].errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'fee' })])
  );
  expect(check('PAYMENT_METHOD', { fee: '2.5' }).payload.adminFee).toBe(2.5);
  expect(check('PAYMENT_METHOD', { fee: '0.125' }).payload.adminFee).toBe(0.125);
});

test('goods advance is inferred from percent, old template header remains readable, and explicit none or outside is rejected', () => {
  const term = { scope: 'Barang (PO)', split: 'Termin / milestone', goodsTerms: '2', dpPct: '30' };
  const inferred = check('PAYMENT_TERM', term);
  expect(inferred.values.advance).toBe('Sebagian (uang muka %)');
  expect(inferred.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'scope' })]));
  expect(check('PAYMENT_TERM', { ...term, advance: 'Tidak ada' }).errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ message: expect.stringMatching(/hanya diisi bila/) })])
  );
  expect(check('PAYMENT_TERM', { ...term, dpOut: 'Ya' }).errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'dpOut', message: expect.stringMatching(/Kosongkan/) })])
  );
  expect(
    check('PAYMENT_TERM', { scope: 'Barang & jasa', split: 'Termin / milestone', goodsTerms: '2', terms: '2', dpOut: 'Ya' })
      .errors
  ).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'dpOut', message: expect.stringMatching(/Kosongkan/) })])
  );
  const spec = specOf('PAYMENT_TERM', context);
  expect(spec.fields.find((field) => field.key === 'dpOut').hint).toBe('Ya/Tidak, khusus Jasa');
  const csv = readRows(
    Buffer.from(
      'Nama Termin;Berlaku Untuk;Cara Penagihan;Uang Muka di Luar Termin (Ya/Tidak)\nBayar akhir;Barang (PO);Sekali tagih;\n'
    ),
    'old.csv',
    definitionOf(spec)
  );
  expect(inspectRows('PAYMENT_TERM', csv, context)[0].errors).toEqual([]);
});

test('service milestones retain supported advance semantics and reject unsupported choices explicitly', () => {
  const service = {
    scope: 'Jasa (SPK)',
    split: 'Termin / milestone',
    terms: '6',
    advance: 'Sebagian (uang muka %)',
    dpPct: '30',
    dpOut: 'Ya',
    retentionPct: '5',
    retentionMonths: '3',
  };
  expect(check('PAYMENT_TERM', service).errors).toEqual([]);
  expect(check('PAYMENT_TERM', service).payload).toMatchObject({
    defaultInstallments: 6,
    defaultAdvancePercent: 30,
    advanceOutsideInstallments: true,
    defaultRetentionPercent: 5,
  });
  ['', 'Tidak'].forEach((dpOut) =>
    expect(check('PAYMENT_TERM', { ...service, dpOut }).errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'dpOut', message: expect.stringMatching(/pilih Ya/) })])
    )
  );
  expect(check('PAYMENT_TERM', { ...service, terms: '25' }).errors.length).toBeGreaterThan(0);
  expect(check('PAYMENT_TERM', { ...service, dpPct: '95' }).errors.length).toBeGreaterThan(0);
  expect(
    check('PAYMENT_TERM', { ...service, advance: 'Penuh (100% di muka)', dpPct: '', dpOut: '' }).errors.length
  ).toBeGreaterThan(0);
});

test('conditional terms are required, inapplicable fields rejected, and goods/service defaults stay distinct', () => {
  expect(check('PAYMENT_TERM', { terms: '3' }).errors.length).toBeGreaterThan(0);
  expect(check('PAYMENT_TERM', { scope: 'Jasa (SPK)', split: 'Termin / milestone' }).errors.length).toBeGreaterThan(0);
  const result = check('PAYMENT_TERM', { scope: 'Barang & jasa', split: 'Termin / milestone', goodsTerms: '3', terms: '6' });
  expect(result.errors).toEqual([]);
  expect(result.payload).toMatchObject({ defaultGoodsInstallments: 3, defaultInstallments: 6 });
  expect(snapshotOf(result.payload, { documentAppliesTo: 'goods' }).value.installments).toBe(3);
  expect(snapshotOf(result.payload).value.installments).toBe(6);
  const repeat = { scope: 'Jasa (SPK)', split: 'Berulang per periode', period: 'Bulanan', periods: '1' };
  expect(check('PAYMENT_TERM', repeat).errors).toEqual([]);
  expect(check('PAYMENT_TERM', { ...repeat, scope: 'Barang (PO)' }).errors.length).toBeGreaterThan(0);
  expect(check('PAYMENT_TERM', { ...repeat, periods: '61' }).errors.length).toBeGreaterThan(0);
});

test.each([
  ['PAYMENT_TERM', 'Template Syarat', 16],
  ['PAYMENT_METHOD', 'Template Metode', 4],
  ['TAX', 'Template Pajak', 6],
  ['NUMBER_FORMAT', 'Template Penomoran', 5],
])('%s workbook keeps the prototype layout and reads its own source row 6', async (kind, sheetName, count) => {
  const spec = specOf(kind, context);
  const workbook = createWorkbook(spec.template(), 3);
  const sheet = workbook.getWorksheet(sheetName);
  expect(sheet.columnCount).toBe(count);
  expect(sheet.getCell('A4').value).toMatch(/^LANGKAH 1:/);
  expect(sheet.getCell('A5').value).toContain('*');
  expect(sheet.getCell('A6').value).toBe('');
  expect(sheet.getCell('A5').fill.fgColor.argb).toBe('FF002B7F');
  expect(sheet.getRow(5).height).toBe(32);
  expect(sheet.views[0]).toMatchObject({ xSplit: 1, ySplit: 5 });
  expect(workbook.getWorksheet('Petunjuk Pengisian').getCell('A3').value).toBe('Nama Kolom');
  spec.fields.forEach((field, col) => {
    sheet.getCell(6, col + 1).value = good[kind][field.key] ?? '';
  });
  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  const loaded = await new ExcelJS.Workbook().xlsx.load(bytes);
  expect(loaded.getWorksheet(sheetName).getCell('A5').value).toContain('*');
  const rows = readRows(bytes, 'template.xlsx', definitionOf(spec));
  expect(rows).toHaveLength(1);
  expect(rows[0].rowNumber).toBe(6);
  expect(inspectRows(kind, rows, context)[0].errors).toEqual([]);
});

test('live eligible account lists appear in reference sheets and dropdowns', () => {
  const build = (accounts) => createWorkbook(specOf('PAYMENT_METHOD', { ...context, accounts }).template(), 0);
  const original = build(context.accounts);
  expect(original.getWorksheet('Referensi Kas & Bank').getColumn(1).values.slice(1)).toEqual(['Akun', '1-10001 · Bank']);
  const updated = build([
    ...context.accounts,
    { _id: 'new', accountNumber: '1-10005', name: 'Baru', category: { categoryID: 'KB' } },
  ]);
  expect(updated.getWorksheet('Referensi Kas & Bank').getCell('A3').value).toBe('1-10005 · Baru');
  expect(updated.getWorksheet('Template Metode').dataValidations.model['B6:B5005']).toMatchObject({
    type: 'list',
    formulae: ['SettingImportOptions1'],
  });
  expect(updated.getWorksheet('Template Metode').getCell('C6').numFmt).toBe('#,##0');
});

test('CSV UTF-8 headers, semicolon delimiters and original row numbers are preserved', () => {
  const spec = specOf('PAYMENT_METHOD', context);
  const rows = readRows(
    Buffer.from('\uFEFFNama Metode Pembayaran;Biaya Admin\n\nTunai;0\n'),
    'data.csv',
    definitionOf(spec)
  );
  expect(rows[0]).toMatchObject({ rowNumber: 3, values: { name: 'Tunai', fee: '0' } });
  expect(inspectRows('PAYMENT_METHOD', rows, context)[0].errors).toEqual([]);
});

test('formula cells and formula-like CSV text cannot be committed', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['Nama Metode Pembayaran'], ['Tunai']]);
  sheet.A2 = { t: 's', v: 'Tunai', f: '"Tunai"' };
  XLSX.utils.book_append_sheet(workbook, sheet, 'Template Metode');
  const rows = readRows(
    XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
    'formula.xlsx',
    definitionOf(specOf('PAYMENT_METHOD', context))
  );
  expect(rows[0].errors[0].field).toBe('name');
  expect(check('PAYMENT_METHOD', { name: '=1+1' }).errors.length).toBeGreaterThan(0);
});

test('5,000 rows are accepted, 5,001 and duplicate/missing headers are rejected', () => {
  const definition = definitionOf(specOf('PAYMENT_METHOD', context));
  const csv = (count) =>
    Buffer.from(`Nama Metode Pembayaran\n${Array.from({ length: count }, (_, index) => `Metode ${index}`).join('\n')}`);
  expect(readRows(csv(5000), 'max.csv', definition)).toHaveLength(5000);
  expect(() => readRows(csv(5001), 'too-many.csv', definition)).toThrow(/5000/);
  expect(() => readRows(Buffer.from('Nama Metode Pembayaran,Nama Metode Pembayaran\nA,B'), 'twice.csv', definition)).toThrow(
    /ganda/
  );
  expect(() => readRows(Buffer.from('Biaya Admin\n0'), 'missing.csv', definition)).toThrow(/Header/);
});
