jest.mock('mongoose', () => ({ default: { startSession: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn(), findOne: jest.fn() } }));
jest.mock('../../../src/modules/account/accountDraft.model', () => ({ AccountDraft: {} }));
jest.mock('../../../src/modules/account/accountDraftLog.model', () => ({ AccountDraftLog: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.service', () => ({ findByCategoryID: jest.fn() }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: {} }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: {} }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/journal', () => ({
  model: { JournalTransaction: {} },
  modelDetail: { JournalTransactionDetail: { findOne: jest.fn() } },
}));
jest.mock('../../../src/modules/account/account.references', () => ({
  findReferencesTo: jest.fn(),
  describeReferences: jest.fn(),
}));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  ensureIndexes: jest.fn(),
  assertAvailable: jest.fn(),
  claim: jest.fn(),
}));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'unit-test-account-preview' } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), error: jest.fn() }));

const mongoose = require('mongoose').default;
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const { createTemplateWorkbook } = require('../../../src/modules/account/account.importTemplate');
const { Account } = require('../../../src/modules/account/account.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const categories = require('../../../src/modules/categoryAccount/categoryAccount.service');
const { findReferencesTo } = require('../../../src/modules/account/account.references');
const { readFile, removeFile } = require('../../../src/utils/multer');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const service = require('../../../src/modules/account/account.service');
const ApiError = require('../../../src/utils/ApiError');

const headers = [
  'Account Number',
  'Account Name',
  'Category ID',
  'Is Contra',
  'Default Tax',
  'Description',
  'Head Account Number',
];
const input = [['1-19001', 'Kas proyek', 'KB', 'Tidak', '', '', '']];
const file = { path: '/uploads/account.xlsx', originalname: 'account.xlsx' };
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
  then: (resolve) => Promise.resolve(value).then(resolve),
});
const setRows = (rows) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...rows]), 'Template');
  readFile.mockReturnValue(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
};
const part = (preview, key) => preview.find((value) => key in value)[key];
let session;

beforeEach(() => {
  jest.clearAllMocks();
  receipts.claim.mockReset();
  receipts.assertAvailable.mockReset();
  Account.find.mockReturnValue(query([]));
  Tax.find.mockReturnValue(query([]));
  findReferencesTo.mockResolvedValue(new Map());
  categories.findByCategoryID.mockImplementation(async (categoryID) =>
    ['KB', 'BOP'].includes(categoryID) ? { _id: `category-${categoryID}`, categoryID, name: categoryID } : null
  );
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  jest.spyOn(service, 'createAccount').mockImplementation(async (data) => ({ ...data, _id: data.accountNumber }));
  setRows(input);
});

test('previews accounts without saving, returning counts and signed approval', async () => {
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({
    totalRows: 1,
    validRows: 1,
    invalidRows: 0,
    canImport: true,
    previewToken: expect.any(String),
  });
  expect(part(preview, 'correctData')[0]).toMatchObject({ accountNumber: '1-19001', category: 'category-KB', rowNumber: 2 });
  expect(service.createAccount).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledWith(file.path);
});

test('styled template stays blank and round-trips entered rows with actual Excel line numbers', async () => {
  const workbook = createTemplateWorkbook([{ categoryID: 'KB', name: 'Kas dan Bank', isDebit: true }]);
  const bytes = await workbook.xlsx.writeBuffer();
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(bytes);
  const sheet = saved.getWorksheet('Account Template');
  expect(sheet.getCell('A1').font).toMatchObject({ name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } });
  expect(sheet.getCell('A4').fill.fgColor.argb).toBe('FF002B7F');
  expect(sheet.getCell('C4').fill.fgColor.argb).toBe('FF0284C7');
  expect(sheet.getCell('A5').value).toBe('Account Number *');
  expect(sheet.getCell('A6').value).toBeNull();
  expect(sheet.getCell('A6').numFmt).toBe('@');
  expect(sheet.getCell('A7').fill.fgColor.argb).toBe('FFF8FAFC');
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
  expect(sheet.getCell('C6').dataValidation.formulae[0]).toContain("'Category Reference'!");
  expect(sheet.getCell('D6').dataValidation.formulae).toEqual(['"Ya,Tidak"']);
  expect(saved.getWorksheet('Reference & Options Guide')).toBeDefined();
  expect(saved.getWorksheet('Category Reference').getCell('D2').value).toBe('1');
  readFile.mockReturnValue(bytes);
  await expect(service.importAccount(file, 'site-a', 'actor')).rejects.toThrow('File belum berisi');
  input[0].forEach((value, index) => {
    sheet.getCell(7, index + 1).value = value;
  });
  readFile.mockReturnValue(await saved.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'correctData')[0]).toMatchObject({ accountNumber: '1-19001', rowNumber: 7 });
  expect(part(preview, 'summary')).toMatchObject({ totalRows: 1, canImport: true });
});

test('styled template errors and formulas point to the entered row and cannot be approved', async () => {
  const workbook = createTemplateWorkbook();
  const sheet = workbook.getWorksheet('Account Template');
  input[0].forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  sheet.getCell('F6').value = { formula: '1+1', result: 2 };
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'wrongData')[0]).toMatchObject({ item: { rowNumber: 6 }, errorItem: ['desc'] });
  expect(part(preview, 'wrongMessages').flat()[0]).toContain('Row 6,');
  expect(part(preview, 'summary')).toMatchObject({ canImport: false, previewToken: null });
});

test('styled template rejects duplicate headers instead of silently reading the wrong column', async () => {
  const workbook = createTemplateWorkbook();
  const sheet = workbook.getWorksheet('Account Template');
  sheet.getCell('H5').value = 'Account Number';
  input[0].forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  await expect(service.importAccount(file, 'site-a', 'actor')).rejects.toThrow('Kolom ganda');
});

test('data row limit excludes the styled title and headers', async () => {
  const rows = Array.from({ length: 5001 }, (_, index) => [`1-${20000 + index}`, `Kas ${index}`, 'KB']);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([['Title'], [], [], ['Step'], headers, ...rows]),
    'Account Template'
  );
  readFile.mockReturnValue(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  await expect(service.importAccount(file, 'site-a', 'actor')).rejects.toThrow('Maksimal 5000 baris data');
});

test.each([
  ['required name', [['1-19001', '', 'KB']], 'name'],
  ['malformed code', [['1-bad', 'Kas', 'KB']], 'accountNumber'],
  ['wrong category prefix', [['6-10001', 'Kas', 'KB']], 'accountNumber'],
  [
    'duplicate code',
    [
      ['1-19001', 'Kas A', 'KB'],
      ['1-19001', 'Kas B', 'KB'],
    ],
    'accountNumber',
  ],
  [
    'duplicate name',
    [
      ['1-19001', 'KAS', 'KB'],
      ['1-19002', 'kas', 'KB'],
    ],
    'name',
  ],
  ['missing parent', [['1-19001', 'Kas', 'KB', '', '', '', '1-99999']], 'headAccountNumber'],
  [
    'hierarchy cycle',
    [
      ['1-19001', 'Kas A', 'KB', '', '', '', '1-19002'],
      ['1-19002', 'Kas B', 'KB', '', '', '', '1-19001'],
    ],
    'headAccountNumber',
  ],
  [
    'cross-category parent',
    [
      ['1-19001', 'Kas', 'KB'],
      ['6-10001', 'Beban', 'BOP', '', '', '', '1-19001'],
    ],
    'headAccountNumber',
  ],
  ['Excel formula', [['1-19001', 'Kas', 'KB', '', '', { f: '1+1', v: 2, t: 'n' }]], 'desc'],
])('marks %s invalid with row-level fields and prevents approval', async (_, rows, field) => {
  setRows(rows);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ canImport: false, previewToken: null });
  expect(part(preview, 'wrongData').some((row) => row.errorItem.includes(field))).toBe(true);
  expect(service.createAccount).not.toHaveBeenCalled();
});

test('an invalid parent invalidates descendant rows', async () => {
  setRows([
    ['1-19001', '', 'KB'],
    ['1-19002', 'Anak', 'KB', '', '', '', '1-19001'],
    ['1-19003', 'Cucu', 'KB', '', '', '', '1-19002'],
  ]);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ totalRows: 3, validRows: 0, invalidRows: 3 });
  expect(part(preview, 'wrongMessages').flat().join(' ')).toContain('akun induk');
});

test('a configured account cannot become a parent in the preview', async () => {
  Account.find.mockReturnValue(
    query([{ _id: 'mapped', accountNumber: '1-10001', name: 'Kas utama', category: 'category-KB' }])
  );
  findReferencesTo.mockResolvedValue(new Map([['mapped', [{ model: 'AccountMapping' }]]]));
  setRows([['1-19001', 'Kas baru', 'KB', '', '', '', '1-10001']]);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary').invalidRows).toBe(1);
  expect(part(preview, 'wrongMessages').flat().join(' ')).toContain('sedang dipakai');
});

test('commits the same uploaded file through createAccount with receipt and creator metadata', async () => {
  const preview = await service.importAccount(file, 'site-a', 'actor');
  await service.confirmImportAccount(undefined, 'site-a', {
    file,
    previewToken: part(preview, 'summary').previewToken,
    performedBy: 'actor',
    performedByName: 'Aldi',
  });
  expect(service.createAccount).toHaveBeenCalledWith(
    expect.objectContaining({
      accountNumber: '1-19001',
      site: 'site-a',
      importInfo: { performedBy: 'actor', performedByName: 'Aldi', importedAt: expect.any(Date) },
    }),
    session
  );
  expect(receipts.claim).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'ACCOUNT', site: 'site-a', imported: 1, performedBy: 'actor' }),
    session
  );
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
});

test('revalidates the current database state on commit', async () => {
  const preview = await service.importAccount(file, 'site-a', 'actor');
  Account.find.mockReturnValue(query([{ _id: 'existing', accountNumber: '1-19001', name: 'Kas lama' }]));
  await expect(
    service.confirmImportAccount(undefined, 'site-a', {
      file,
      previewToken: part(preview, 'summary').previewToken,
      performedBy: 'actor',
    })
  ).rejects.toThrow('Data berubah');
  expect(service.createAccount).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('rejects a tampered approved dataset, including site/actor changes', async () => {
  const preview = await service.importAccount(file, 'site-a', 'actor');
  const token = part(preview, 'summary').previewToken;
  const data = part(preview, 'correctData');
  await expect(
    service.confirmImportAccount([{ ...data[0], name: 'Tampered' }], 'site-a', { previewToken: token, performedBy: 'actor' })
  ).rejects.toThrow('Pratinjau tidak valid');
  await expect(service.confirmImportAccount(data, 'site-b', { previewToken: token, performedBy: 'actor' })).rejects.toThrow(
    'Pratinjau tidak valid'
  );
  await expect(service.confirmImportAccount(data, 'site-a', { previewToken: token, performedBy: 'other' })).rejects.toThrow(
    'Pratinjau tidak valid'
  );
  expect(service.createAccount).not.toHaveBeenCalled();
});

test('duplicate file claims and later posting failures abort the complete transaction', async () => {
  const preview = await service.importAccount(file, 'site-a', 'actor');
  const data = part(preview, 'correctData');
  const options = { previewToken: part(preview, 'summary').previewToken, performedBy: 'actor' };
  receipts.claim.mockRejectedValueOnce(new ApiError(409, 'File sudah diimport'));
  await expect(service.confirmImportAccount(data, 'site-a', options)).rejects.toMatchObject({ statusCode: 409 });
  expect(service.createAccount).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  service.createAccount.mockRejectedValueOnce(new ApiError(400, 'Account changed'));
  await expect(service.confirmImportAccount(data, 'site-a', options)).rejects.toThrow('Account changed');
  expect(session.abortTransaction).toHaveBeenCalledTimes(2);
  expect(session.commitTransaction).not.toHaveBeenCalled();
});
