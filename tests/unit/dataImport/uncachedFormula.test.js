const ExcelJS = require('exceljs');
const { readAccountWorkbook } = require('../../../src/modules/account/account.importFile');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { readImportRows, COLUMNS } = require('../../../src/modules/journal/journal.import');
const { specOf, definitionOf, inspectRows } = require('../../../src/modules/settingsImport/settingsImport.rules');

// Files saved by programs other than Excel can hold a formula without a cached result.
// SheetJS used to drop such cells, so they read as blank and slipped past the formula check.
const xlsxOf = async (sheetName, rows, styledBlankRows = 0) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  rows.forEach((values) => sheet.addRow(values));
  for (let i = 0; i < styledBlankRows; i += 1) {
    const row = sheet.addRow([]);
    row.getCell(1).numFmt = '@';
    row.getCell(2).numFmt = '@';
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const context = {
  existing: [],
  accounts: [
    { _id: 'bank', accountNumber: '1-10001', name: 'Bank', category: { categoryID: 'KB' } },
    { _id: 'fee', accountNumber: '8-10002', name: 'Admin', category: { categoryID: 'BOP' } },
  ],
};

describe('formulas without a cached result', () => {
  test('the workbook keeps the formula cell and drops empty styled stubs', async () => {
    const bytes = await xlsxOf('S', [['Biaya'], [{ formula: '1000+500' }], [{ formula: '1+1', result: 2 }]], 2);
    const sheet = readAccountWorkbook('data.xlsx', bytes).Sheets.S;
    expect(sheet.A2).toMatchObject({ f: '1000+500' });
    expect(sheet.A3).toMatchObject({ f: '1+1', v: 2 });
    expect(sheet.A4).toBeUndefined();
    expect(sheet.A5).toBeUndefined();
  });

  test('settings import rejects an admin fee formula instead of reading it as free', async () => {
    const spec = specOf('PAYMENT_METHOD', context);
    const bytes = await xlsxOf(
      'Template Metode',
      [
        ['Nama Metode Pembayaran', 'Akun Pembayaran', 'Biaya Admin', 'Akun Biaya Admin'],
        ['Transfer', '1-10001', { formula: '2000+500' }, '8-10002'],
        ['Tunai', '1-10001', '', ''],
      ],
      3
    );
    const rows = readRows(bytes, 'metode.xlsx', definitionOf(spec));
    expect(rows.map((row) => row.rowNumber)).toEqual([2, 3]);
    const [transfer, cash] = inspectRows('PAYMENT_METHOD', rows, context);
    expect(transfer.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'fee', message: 'Gunakan nilai, bukan rumus Excel.' })])
    );
    expect(transfer.payload).toBeNull();
    expect(cash.errors).toEqual([]);
  });

  test('a row holding only uncached formulas is rejected, not skipped as blank', async () => {
    const spec = specOf('PAYMENT_METHOD', context);
    const bytes = await xlsxOf('Template Metode', [
      ['Nama Metode Pembayaran', 'Biaya Admin'],
      ['Tunai', '0'],
      [{ formula: 'A2' }, { formula: '1+1' }],
    ]);
    const rows = readRows(bytes, 'metode.xlsx', definitionOf(spec));
    expect(rows.map((row) => row.rowNumber)).toEqual([2, 3]);
    expect(rows[1].errors.map((error) => error.field)).toEqual(['name', 'fee']);
  });

  test('journal import rejects uncached formulas, including on an otherwise blank row', async () => {
    const header = COLUMNS.map((column) => column.key);
    const bytes = await xlsxOf(
      'Journal Template',
      [
        header,
        ['J1', '01/12/2026', '001-100', 'Kas', { formula: '500*2' }, 0, ''],
        header.map((_, i) => (i === 4 ? { formula: '1+1' } : '')),
      ],
      2
    );
    const rows = readImportRows(bytes, 'jurnal.xlsx');
    expect(rows.map((row) => row.row)).toEqual([2, 3]);
    rows.forEach((row) =>
      expect(row.errors).toEqual([expect.objectContaining({ field: 'debit', message: 'Gunakan nilai, bukan rumus Excel.' })])
    );
  });
});
