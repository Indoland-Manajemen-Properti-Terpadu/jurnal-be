const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const {
  definitionOf,
  inspectRows,
  referenceChoices,
} = require('../../../src/modules/purchaseBill/purchaseBill.expenseImport.rules');
const { createTemplateWorkbook } = require('../../../src/modules/purchaseBill/purchaseBill.expenseImport.template');
const { readRows } = require('../../../src/modules/productImport/productImport.file');

const context = () => ({
  contacts: [{ _id: 'vendor', displayName: 'PLN', contactNumber: 'C-01' }],
  accounts: [
    { _id: 'expense', accountNumber: '5-10001', name: 'Listrik' },
    { _id: 'bank', accountNumber: '1-10001', name: 'Bank', isBankAndCash: true },
  ],
  taxes: [
    { _id: 'ppn', name: 'PPN 11%', taxType: 'ppn', rate: 11 },
    { _id: 'pph', name: 'PPh 23 2%', taxType: 'other', rate: 2 },
  ],
  tags: [{ _id: 'tower', name: 'Tower A' }],
  existing: [],
});
const row = (values = {}, rowNumber = 6) => ({
  rowNumber,
  values: {
    vendor: 'PLN',
    invoice: 'INV-01',
    date: '01/11/2026',
    name: 'Listrik',
    description: 'Tower A',
    account: '5-10001',
    price: '1000000',
    ...values,
  },
  errors: [],
});
const inspect = (rows, ctx = context(), precision = 2) => inspectRows(rows, ctx, precision, '2026-12-28');
const errors = (result) => result.rows.flatMap((item) => item.errors);

describe('PRO-202 expense import contract', () => {
  test('groups two lines, applies exclusive VAT/withholding, and matches the acceptance totals', () => {
    const result = inspect([
      row({ tax: 'PPN 11%', tax2: 'PPh 23 2%', tags: 'Tower A' }),
      row({ description: 'Tower B', price: 500000 }, 7),
    ]);
    expect(errors(result)).toEqual([]);
    expect(result.documents).toHaveLength(1);
    expect(result.documents[0].totals).toMatchObject({
      subtotal: 1500000,
      taxAmount: 110000,
      total: 1610000,
      withholdingAmount: 20000,
      finalAmount: 1590000,
    });
    expect(result.documents[0].payload).toMatchObject({
      payLater: true,
      dueDate: '2026-11-15T00:00:00+07:00',
      tags: ['tower'],
      lines: [{ gross: 1110000, ppnTax: 'ppn', pphTax: 'pph' }, { gross: 500000 }],
    });
  });
  test('keeps tax-inclusive values and honors precision 3', () => {
    const result = inspect([row({ price: '1110.123', inclusive: 'Ya', tax: 'PPN 11%' })], context(), 3);
    expect(result.documents[0].totals).toMatchObject({ total: 1110.123, subtotal: 1000.111, taxAmount: 110.012 });
  });
  test('accepts two different additive or deductive taxes instead of imposing a tax-type restriction', () => {
    const ctx = context();
    ctx.taxes.push(
      { _id: 'add2', name: 'PPN tambahan', rate: 5, taxType: 'ppn' },
      { _id: 'deduct2', name: 'PPh lainnya', rate: 2.5, taxType: 'other' }
    );
    const add = inspect([row({ price: 1000, tax: 'PPN 11%', tax2: 'PPN tambahan' })], ctx);
    expect(errors(add)).toEqual([]);
    expect(add.documents[0].totals).toMatchObject({ total: 1160, taxAmount: 160 });
    expect(add.documents[0].payload.lines[0].taxes).toEqual(['ppn', 'add2']);
    const deduct = inspect([row({ price: 1000, tax: 'PPh 23 2%', tax2: 'PPh lainnya' })], ctx);
    expect(errors(deduct)).toEqual([]);
    expect(deduct.documents[0].totals).toMatchObject({ total: 1000, withholdingAmount: 45, finalAmount: 955 });
  });
  test('numberless rows are separate documents and identical ones are duplicates', () => {
    expect(inspect([row({ invoice: '' }), row({ invoice: '', description: 'Tower B' }, 7)]).documents).toHaveLength(2);
    expect(errors(inspect([row({ invoice: '' }), row({ invoice: '' }, 7)]))).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'invoice' })])
    );
  });
  test('existing invoice key includes its date; numberless duplicate matches line content', () => {
    const ctx = context();
    ctx.existing = [
      {
        vendor: 'vendor',
        transactionDate: '2026-11-01T00:00:00+07:00',
        vendorInvoiceNumber: 'INV-01',
        transactionNumber: 'B-01',
        items: [],
      },
    ];
    expect(errors(inspect([row()], ctx))).toHaveLength(1);
    expect(errors(inspect([row({ date: '02/11/2026' })], ctx))).toEqual([]);
    ctx.existing[0].vendorInvoiceNumber = '';
    ctx.existing[0].items = [{ expenseCategory: 'Listrik', description: 'Tower A', expenseGross: 1000000 }];
    expect(errors(inspect([row({ invoice: '' })], ctx))).toHaveLength(1);
  });
  test('disambiguates duplicate contacts and excludes heads/archived/non-expense accounts', () => {
    const ctx = context();
    ctx.contacts.push({ _id: 'vendor2', displayName: 'PLN', contactNumber: 'C-02' });
    ctx.accounts.push(
      { _id: 'head', name: 'Head', accountNumber: '5-10000', subAccount: ['expense'] },
      { _id: 'archived', name: 'Archived', accountNumber: '6-10000', isArchived: true }
    );
    expect(referenceChoices(ctx).vendor.map((item) => item.label)).toEqual(['PLN · C-01', 'PLN · C-02']);
    expect(referenceChoices(ctx).account).toHaveLength(1);
    expect(errors(inspect([row()], ctx))).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'vendor' })]));
    expect(errors(inspect([row({ vendor: 'PLN · C-02' })], ctx))).toEqual([]);
    expect(errors(inspect([row({ vendor: 'PLN · C-02', account: '5-10000' })], ctx))).toHaveLength(1);
  });
  test.each([
    [{ vendor: '' }, 'vendor'],
    [{ account: 'missing' }, 'account'],
    [{ name: '' }, 'name'],
    [{ description: '' }, 'description'],
    [{ price: 0 }, 'price'],
    [{ price: -1 }, 'price'],
    [{ price: 'Rp 1000' }, 'price'],
    [{ price: '1,000' }, 'price'],
    [{ price: '1.000.000' }, 'price'],
    [{ date: '31/02/2026' }, 'date'],
    [{ date: '29/12/2026' }, 'date'],
    [{ due: '31/10/2026' }, 'due'],
    [{ status: 'invalid' }, 'status'],
    [{ status: 'Sudah dibayar' }, 'source'],
    [{ status: 'Sudah dibayar', source: '1-10001', paidDate: '29/12/2026' }, 'paidDate'],
    [{ status: 'Sudah dibayar', source: '1-10001', paidDate: '31/10/2026' }, 'paidDate'],
    [{ status: 'Sudah dibayar', source: '1-10001', paidDate: '02/11/2026', due: '15/11/2026' }, 'due'],
    [{ source: '1-10001' }, 'status'],
    [{ tax: 'missing' }, 'tax'],
    [{ tax2: 'PPh 23 2%' }, 'tax2'],
    [{ tax: 'PPN 11%', tax2: 'PPN 11%' }, 'tax2'],
    [{ taxNo: '010.000' }, 'taxNo'],
    [{ tags: 'Missing' }, 'tags'],
    [{ inclusive: 'invalid' }, 'inclusive'],
  ])('rejects invalid cells %p at their source row', (values, field) => {
    const result = inspect([row(values)]);
    expect(result.rows[0].rowNumber).toBe(6);
    expect(errors(result)).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
    expect(result.documents).toEqual([]);
  });
  test('paid drafts resolve the bank and clear due date', () => {
    const result = inspect([row({ status: 'Sudah dibayar', source: '1-10001', paidDate: '02/11/2026' })]);
    expect(errors(result)).toEqual([]);
    expect(result.documents[0].payload).toMatchObject({ dueDate: null, payLater: false, paidDirect: { account: 'bank' } });
  });
  test('conflicting shared fields, repeated lines and excessive withholding fail', () => {
    expect(errors(inspect([row({ memo: 'A' }), row({ memo: 'B', description: 'B' }, 7)]))).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'memo' })])
    );
    expect(errors(inspect([row(), row({}, 7)]))).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'description' })])
    );
    const ctx = context();
    ctx.taxes[1].rate = 200;
    expect(errors(inspect([row({ tax: 'PPh 23 2%' })], ctx))).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'tax' })])
    );
  });
  test('accepts XLSX dates and propagates formula errors', () => {
    expect(errors(inspect([row({ date: 46327 })]))).toEqual([]);
    const input = row();
    input.errors = [{ field: 'price', message: 'Gunakan nilai, bukan rumus Excel.' }];
    expect(inspect([input]).documents).toEqual([]);
  });
});

describe('PRO-202 Excel and CSV', () => {
  test('workbook matches prototype groups, row 6, reference dropdowns and site precision', async () => {
    const workbook = createTemplateWorkbook(context(), 3);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Template Biaya',
      'Petunjuk Pengisian',
      'Referensi Penerima',
      'Referensi Rekening',
      'Referensi Akun',
      'Referensi Pajak',
    ]);
    const sheet = workbook.getWorksheet('Template Biaya');
    expect(sheet.getCell('A4').value).toContain('TAGIHAN');
    expect(sheet.getCell('H4').value).toContain('RINCIAN BIAYA');
    expect(sheet.getCell('N4').value).toContain('TAMBAHAN');
    expect(sheet.getCell('A5').value).toBe('Penerima *');
    expect(sheet.getCell('K6').numFmt).toContain('0.000');
    expect(sheet.dataValidations.model['A6:A5005'].type).toBe('list');
    expect(sheet.getRow(1).height).toBe(26);
    expect(sheet.getRow(4).height).toBe(24);
    expect(sheet.getRow(5).height).toBe(32);
    expect(sheet.getCell('A1').font.color.argb).toBe('FF1E3A8A');
    expect(sheet.getColumn(11).width).toBe(22);
    expect(sheet.getColumn(14).width).toBe(20);
    const guide = workbook.getWorksheet('Petunjuk Pengisian');
    expect(guide.getColumn(1).width).toBe(27);
    expect(guide.getColumn(2).width).toBe(96);
    expect(guide.getRow(4).height).toBe(56);
    expect(guide.getCell('C4').value).toBe('PLN');
    expect(workbook.getWorksheet('Referensi Pajak').getRow(1).values.slice(1)).toEqual(['Pajak', 'Sifat', 'Pajak Kedua']);
    expect(workbook.getWorksheet('Referensi Pajak').getCell('B2').value).toBe('Menambah tagihan');
    expect(workbook.getWorksheet('Referensi Pajak').getCell('B3').value).toBe('Memotong pembayaran');
    const source = row().values;
    definitionOf().columns.forEach((column, index) => {
      sheet.getCell(6, index + 1).value = source[column.key] || '';
    });
    const bytes = await workbook.xlsx.writeBuffer();
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(bytes);
    expect(reopened.getWorksheet('Template Biaya').getCell('A6').value).toBe('PLN');
    expect(inspect(readRows(bytes, 'biaya.xlsx', definitionOf())).documents).toHaveLength(1);
  });
  test('reads Indonesian CSV headers, rejects missing headers, 5001 rows and Excel formulas', () => {
    const { columns } = definitionOf();
    const bytes = Buffer.from(
      `${columns.map((column) => column.title).join(';')}\n${columns
        .map((column) => row().values[column.key] || '')
        .join(';')}`
    );
    expect(inspect(readRows(bytes, 'biaya.csv', definitionOf())).documents).toHaveLength(1);
    expect(() => readRows(Buffer.from('A;B\n1;2'), 'biaya.csv', definitionOf())).toThrow('Header');
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      columns.map((column) => column.title),
      ...Array.from({ length: 5001 }, () => columns.map((column) => row().values[column.key] || '')),
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, 'Template Biaya');
    expect(() => readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'biaya.xlsx', definitionOf())).toThrow(
      '5000'
    );
    const small = XLSX.utils.aoa_to_sheet([
      columns.map((column) => column.title),
      columns.map((column) => row().values[column.key] || ''),
    ]);
    small.K2 = { t: 'n', f: '1000000+1', v: 1000001 };
    workbook.Sheets['Template Biaya'] = small;
    expect(
      readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'biaya.xlsx', definitionOf())[0].errors
    ).toEqual([expect.objectContaining({ field: 'price' })]);
  });
});
