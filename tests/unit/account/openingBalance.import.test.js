const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const {
  inspectOpeningRows,
  validateTemplateBalances,
  amountOf,
} = require('../../../src/modules/account/openingBalance.importRules');
const { OPENING_IMPORT, createOpeningTemplate } = require('../../../src/modules/account/openingBalance.importTemplate');
const { readRows } = require('../../../src/modules/productImport/productImport.file');

const id = (n) => String(n).padStart(24, '0');
const accounts = [
  { _id: id(1), accountNumber: '00123', name: 'Kas', debit: 100, credit: 0, amount: 999 },
  { _id: id(2), accountNumber: '2-10000', name: 'Hutang' },
  { _id: id(3), accountNumber: '3-10000', name: 'Ekuitas Saldo Awal' },
  { _id: id(4), accountNumber: '1-00000', name: 'Induk', subAccount: [id(1)] },
  { _id: id(5), accountNumber: '6-00001', name: 'Arsip', isArchived: true },
];
const row = (accountNumber, debit = '', credit = '', rowNumber = 6) => ({
  rowNumber,
  values: { accountNumber, debit, credit },
  errors: [],
});
const inspect = (rows) => inspectOpeningRows(rows, accounts, 3);

test('prefilled workbook round-trips current editor values at non-default display precision and includes all three sheets', async () => {
  const values = [
    { account: id(1), debit: 1234.56, credit: 0 },
    { account: id(2), debit: 0, credit: 44.25 },
  ];
  const workbook = createOpeningTemplate(accounts, values, 3);
  const saved = new ExcelJS.Workbook();
  const bytes = await workbook.xlsx.writeBuffer();
  await saved.xlsx.load(bytes);
  expect(saved.worksheets.map((sheet) => sheet.name)).toEqual([
    'Template Saldo Awal',
    'Petunjuk Pengisian',
    'Referensi Akun',
  ]);
  const sheet = saved.getWorksheet('Template Saldo Awal');
  expect(sheet.getRow(5).values.slice(1)).toEqual(['Nomor Akun *', 'Debit', 'Kredit']);
  expect(sheet.getCell('B6').numFmt).toBe('#,##0.000');
  expect(sheet.getCell('B6').value).toBe(1234.56);
  expect(sheet.getCell('A8').value).toBe('3-10000 · Ekuitas Saldo Awal');
  expect(sheet.getCell('A9').value).toBeNull();
  expect(sheet.getCell('A5005').dataValidation.errorStyle).toBe('stop');
  const result = inspect(readRows(bytes, 'opening.xlsx', OPENING_IMPORT));
  expect(result.rows).toHaveLength(2);
  expect(result.rows.every((item) => !item.errors.length)).toBe(true);
  expect(result.balances).toEqual([...values, { account: id(3), debit: 0, credit: 0 }]);
});

test('replacement zeros omitted accounts, keeps raw cents and accepts unbalanced input without auto-posting equity', () => {
  const result = inspect([row('00123', '12.34')]);
  expect(result.balances).toEqual([
    { account: id(1), debit: 12.34, credit: 0 },
    { account: id(2), debit: 0, credit: 0 },
    { account: id(3), debit: 0, credit: 0 },
  ]);
  expect(result.summary).toEqual({ totalDebit: 12.34, totalCredit: 0, difference: 12.34 });
  expect(inspectOpeningRows([row('00123', '12.34')], accounts, 0)).toMatchObject({
    summary: { totalDebit: 12 },
    balances: [{ account: id(1), debit: 12.34, credit: 0 }, expect.anything(), expect.anything()],
  });
});

test.each(['-1', '1,000', '1.000,25', 'Rp 10', '1e3', '1.001', '1.230', 'Infinity', '10000000000000'])(
  'rejects invalid nominal %s',
  (value) => {
    expect(inspect([row('00123', value)]).rows[0].errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'debit' })])
    );
  }
);

test('rejects both sides, head, archive, foreign/missing accounts and duplicate rows including zeros', () => {
  expect(inspect([row('00123', 5, 4)]).rows[0].errors.some((error) => error.field === 'credit')).toBe(true);
  ['1-00000', '6-00001', 'unknown', ''].forEach((number) =>
    expect(inspect([row(number, 1)]).rows[0].errors.some((error) => error.field === 'accountNumber')).toBe(true)
  );
  const duplicate = inspect([row('00123', '', '', 7), row('00123 · Kas', 10, '', 9)]);
  expect(duplicate.rows.map((item) => item.rowNumber)).toEqual([7, 9]);
  duplicate.rows.forEach((item) =>
    expect(item.errors.some((error) => error.message.includes('lebih dari satu'))).toBe(true)
  );
});

test('zero-only files are rejected while unused valid accounts are omitted from preview', () => {
  expect(() => inspect([row('00123', 0), row('2-10000')])).toThrow('Belum ada akun');
  expect(inspect([row('00123', 10), row('2-10000')]).rows).toHaveLength(1);
});

test.each([',', ';'])('CSV %s retains leading zeros, UTF-8 and the original source row number', (delimiter) => {
  const source = `\uFEFFNomor Akun${delimiter}Debit${delimiter}Kredit\n\n00123${delimiter}10.25${delimiter}\n`;
  const rows = readRows(Buffer.from(source), 'opening.csv', OPENING_IMPORT);
  expect(rows[0]).toMatchObject({ rowNumber: 3, values: { accountNumber: '00123', debit: '10.25' } });
  expect(inspect(rows).rows[0].errors).toEqual([]);
});

test('a formula is invalid even on an otherwise blank/zero row and missing amount headers fail clearly', () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Nomor Akun', 'Debit', 'Kredit'],
      ['00123', { f: '5+5', v: 10, t: 'n' }, ''],
    ]),
    'Template Saldo Awal'
  );
  const rows = readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'opening.xlsx', OPENING_IMPORT);
  expect(inspect(rows).rows[0].errors).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'debit', message: expect.stringContaining('rumus') })])
  );
  expect(() => readRows(Buffer.from('Nomor Akun,Debit\n00123,10'), 'opening.csv', OPENING_IMPORT)).toThrow('Kredit');
});

test('editor snapshot accepts zeros but rejects duplicate, unpostable or invalid amounts before creating a download', () => {
  expect(validateTemplateBalances([], accounts)).toEqual([]);
  expect(() => validateTemplateBalances([{ account: id(4), debit: 1 }], accounts)).toThrow('Daftar akun berubah');
  expect(() => validateTemplateBalances([{ account: id(1) }, { account: id(1) }], accounts)).toThrow('duplikat');
  expect(() => validateTemplateBalances([{ account: id(1), debit: 1.111 }], accounts)).toThrow('2 angka');
  expect(amountOf('0.01')).toEqual({ value: 0.01 });
});
