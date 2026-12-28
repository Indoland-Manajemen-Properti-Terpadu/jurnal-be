const XLSX = require('xlsx');
const {
  inspectBudgetRows,
  spreadEven,
  eligibleAccounts,
  amountOf,
  MAX_BUDGET_AMOUNT,
} = require('../../../src/modules/budget/budget.importRules');
const { createBudgetTemplate, BUDGET_IMPORT } = require('../../../src/modules/budget/budget.importTemplate');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const validation = require('../../../src/modules/budget/budget.validations');

const account = (id, accountNumber, categoryID, extra = {}) => ({
  _id: id,
  accountNumber,
  name: `Akun ${id}`,
  category: { categoryID },
  ...extra,
});
const accounts = [
  account('expense', '6-10001', 'BOP'),
  account('income', '4-10001', 'PDP'),
  account('rare', '4-30001', 'PDP'),
  account('head', '6-10000', 'BOP', { subAccount: ['expense'] }),
  account('bank', '1-10001', 'KSB'),
  account('archived', '6-10002', 'BOP', { isArchived: true }),
];
const row = (code, values = {}, rowNumber = 6, errors = []) => ({ rowNumber, values: { account: code, ...values }, errors });
const inspect = (rows) => inspectBudgetRows(rows, accounts, 3);

test('spreads 120000001 exactly, with the remainder in December', () => {
  expect(spreadEven(120000001)).toEqual([...Array(11).fill(10000000), 10000001]);
  const result = inspect([row('4-10001', { annual: '120000001' })]);
  expect(result.lines.map((line) => line.amount)).toEqual(spreadEven(120000001));
  expect(result.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(120000001);
});
test('empty rows are unchanged and do not duplicate a filled row; partial months zero all other months', () => {
  const result = inspect([row('4-10001'), row('4-10001 · Akun income', { m2: 15.6 }, 7), row('6-10001')]);
  expect(result.rows).toHaveLength(1);
  expect(result.lines).toHaveLength(12);
  expect(result.lines[1].amount).toBe(16);
  expect(result.lines.filter((line) => line.month !== 2).every((line) => line.amount === 0)).toBe(true);
  expect(result.lines.every((line) => line.account === 'income')).toBe(true);
});
test('explicit zero is an input, while a file with only blank amounts is rejected', () => {
  expect(inspect([row('4-10001', { annual: 0 })]).lines).toHaveLength(12);
  expect(() => inspect([row('4-10001')])).toThrow('Belum ada');
});
test.each(['missing', '6-10000', '1-10001', '6-10002'])(
  'rejects unknown, head, balance sheet and archived account %s atomically',
  (code) => {
    const result = inspect([row('4-10001', { annual: 12 }), row(code, { m1: 20 }, 7)]);
    expect(result.lines).toEqual([]);
    expect(result.rows[1].errors[0].field).toBe('account');
  }
);
test('duplicates mark both filled occurrences and discard every line', () => {
  const result = inspect([row('4-10001', { annual: 1 }), row('4-10001 · label', { annual: 2 }, 7)]);
  expect(result.rows.every((item) => item.errors.some((error) => /lebih dari satu/.test(error.message)))).toBe(true);
  expect(result.lines).toEqual([]);
});
test.each(['-1', 'Rp 1000', '1.000', '1,000', '1 000', '=SUM(1,2)', '1e5', 'Infinity'])(
  'rejects unsafe amount text %s',
  (value) => {
    expect(inspect([row('4-10001', { m1: value })]).lines).toEqual([]);
  }
);
test('checks both annual and monthly totals after whole rupiah rounding', () => {
  expect(inspect([row('4-10001', { m1: 5.5, m2: 4.4, annual: 10 })]).rows[0].errors).toEqual([]);
  expect(inspect([row('4-10001', { m1: 5, annual: 6 })]).lines).toEqual([]);
  expect(inspect([row('4-10001', { m1: MAX_BUDGET_AMOUNT, m2: 1 })]).lines).toEqual([]);
  expect(amountOf(Infinity).error).toBeTruthy();
  expect(amountOf(-1).error).toBeTruthy();
});
test('template uses PL order, keeps rare accounts in references and keeps existing rare inputs', async () => {
  expect(eligibleAccounts(accounts).map((item) => item._id)).toEqual(['income', 'rare', 'expense']);
  const workbook = createBudgetTemplate(accounts, [], 2026, 3);
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
    'Template Anggaran',
    'Petunjuk Pengisian',
    'Referensi Akun',
  ]);
  const sheet = workbook.getWorksheet('Template Anggaran');
  expect(sheet.getRow(5).values.slice(1)).toEqual([
    'Akun *',
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
    'Setahun',
  ]);
  expect(sheet.getCell('A6').value).toContain('4-10001');
  expect(sheet.getCell('A7').value).toContain('6-10001');
  expect(sheet.getCell('B6').numFmt).toBe('#,##0.000');
  expect(workbook.getWorksheet('Referensi Akun').getCell('A3').value).toContain('4-30001');
  expect(workbook.getWorksheet('Referensi Akun').getCell('B3').value).toBe('Pendapatan usaha');
  const prefilled = createBudgetTemplate(accounts, [{ account: 'rare', month: 1, amount: 0 }], 2026, 0);
  expect(prefilled.getWorksheet('Template Anggaran').getCell('A7').value).toContain('4-30001');
});
test('downloading and reuploading the current editor is lossless, including explicit zeros', async () => {
  const original = ['income', 'rare'].flatMap((id) =>
    spreadEven(120000001).map((amount, index) => ({ account: id, month: index + 1, amount: index === 0 ? 0 : amount }))
  );
  const bytes = await createBudgetTemplate(accounts, original, 2026, 4).xlsx.writeBuffer();
  const result = inspect(readRows(bytes, 'template.xlsx', BUDGET_IMPORT));
  expect(result.lines).toEqual(original);
});
test('rejects Excel formulas with cached zero values and formulas in additional columns', () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Akun', 'Januari', 'Extra'],
    ['4-10001', 0, ''],
  ]);
  sheet.B2 = { t: 'n', v: 0, f: '1-1' };
  sheet.C2 = { t: 'n', v: 0, f: '1-1' };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, BUDGET_IMPORT.sheet);
  const result = inspect(readRows(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'file.xlsx', BUDGET_IMPORT));
  expect(result.lines).toEqual([]);
  expect(result.rows[0].errors).toHaveLength(2);
});
test('accepts UTF-8 CSV, rejects duplicate/missing headers and enforces 5000 rows', () => {
  const csv = (source) => readRows(Buffer.from(source), 'file.csv', BUDGET_IMPORT);
  expect(inspect(csv('Akun;Setahun\n4-10001;120000001')).lines[11].amount).toBe(10000001);
  expect(() => csv('Akun,Akun,Setahun\n4-10001,4-10001,12')).toThrow('Kolom ganda');
  expect(() => csv('Januari\n100')).toThrow('Header');
  expect(csv(`Akun,Setahun\n${'4-10001,1\n'.repeat(5000)}`)).toHaveLength(5000);
  expect(() => csv(`Akun,Setahun\n${'4-10001,1\n'.repeat(5001)}`)).toThrow('5000');
});
test('draft validation permits 5000 account rows expanded to months, rejecting negatives and duplicate pairs in service', () => {
  const valid = { name: 'Anggaran', year: 2026, lines: [{ account: '000000000000000000000001', month: 1, amount: -1 }] };
  expect(validation.create.body.validate(valid).error).toBeTruthy();
  valid.lines = Array.from({ length: 60000 }, () => ({ account: '000000000000000000000001', month: 1, amount: 0 }));
  expect(validation.create.body.validate(valid).error).toBeUndefined();
});
