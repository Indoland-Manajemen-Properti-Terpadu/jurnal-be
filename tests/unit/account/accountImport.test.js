jest.mock('mongoose', () => ({ default: { startSession: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn(), findOne: jest.fn() } }));
jest.mock('../../../src/modules/account/accountDraft.model', () => ({ AccountDraft: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/account/accountDraftLog.model', () => ({ AccountDraftLog: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: { find: jest.fn() } }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.service', () => ({ findByCategoryID: jest.fn() }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: {} }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: {} }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/cashFlow/cashFlow.model', () => ({ CashFlowConfig: {} }));
jest.mock('../../../src/modules/journal', () => ({
  model: { JournalTransaction: { findOne: jest.fn() } },
  modelDetail: { JournalTransactionDetail: { findOne: jest.fn(), distinct: jest.fn() } },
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
const { CategoryAccount } = require('../../../src/modules/categoryAccount/categoryAccount.model');
const { AccountDraft } = require('../../../src/modules/account/accountDraft.model');
const {
  model: { JournalTransaction },
  modelDetail: { JournalTransactionDetail },
} = require('../../../src/modules/journal');
const accountValidation = require('../../../src/modules/account/account.validations');
const categories = require('../../../src/modules/categoryAccount/categoryAccount.service');
const { findReferencesTo, describeReferences } = require('../../../src/modules/account/account.references');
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
const templateInput = ['1-XXXX Kas & Bank', '1-19001', 'Kas proyek', 'Tidak', '', '', ''];
const categoryOptions = [
  { _id: 'category-KB', categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
  { _id: 'category-BOP', categoryID: 'BOP', name: 'Beban Operasional', isDebit: true },
  { _id: 'category-AT', categoryID: 'AT', name: 'Aktiva Tetap', isDebit: true },
];
const file = { path: '/uploads/account.xlsx', originalname: 'account.xlsx' };
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
  then: (resolve) => Promise.resolve(value).then(resolve),
});
const setRows = (rows, columnHeaders = headers) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([columnHeaders, ...rows]), 'Template');
  readFile.mockReturnValue(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
};
const part = (preview, key) => preview.find((value) => key in value)[key];
let session;

beforeEach(() => {
  jest.clearAllMocks();
  receipts.claim.mockReset();
  receipts.assertAvailable.mockReset();
  Account.find.mockReturnValue(query([]));
  AccountDraft.findOne.mockReturnValue(query(null));
  JournalTransaction.findOne.mockReturnValue(query(null));
  JournalTransactionDetail.findOne.mockReturnValue(query(null));
  JournalTransactionDetail.distinct.mockResolvedValue([]);
  Tax.find.mockReturnValue(query([]));
  CategoryAccount.find.mockReturnValue(query(categoryOptions));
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
  Tax.find.mockReturnValue(query([{ _id: 'tax-ppn', name: 'PPN 11%', taxCode: 'PPN11' }]));
  const bytes = await service.downloadImportTemplate('site-a');
  expect(Tax.find).toHaveBeenCalledWith({ site: 'site-a' }, 'name taxCode');
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(bytes);
  const sheet = saved.getWorksheet('Template Akun');
  expect(sheet.getCell('A1').font).toMatchObject({ name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } });
  expect(sheet.getCell('A4').fill.fgColor.argb).toBe('FF002B7F');
  expect(sheet.getCell('D4').fill.fgColor.argb).toBe('FF0284C7');
  expect(sheet.getRow(5).values.slice(1)).toEqual([
    'Kategori *',
    'Nomor Akun *',
    'Nama Akun *',
    'Akun Kontra (Ya/Tidak)',
    'Pajak Default',
    'Keterangan',
    'Nomor Akun Induk',
  ]);
  expect(sheet.getCell('A6').value).toBeNull();
  expect(sheet.getCell('A6').numFmt).toBe('@');
  expect(sheet.getCell('A7').fill.fgColor.argb).toBe('FFF8FAFC');
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
  expect(sheet.getCell('A6').dataValidation).toMatchObject({
    type: 'list',
    formulae: ['AccountCategories'],
    showErrorMessage: true,
    errorStyle: 'stop',
  });
  expect(sheet.getCell('A5005').dataValidation.formulae).toEqual(['AccountCategories']);
  expect(sheet.getCell('E5005').dataValidation).toMatchObject({
    type: 'list',
    formulae: ['AccountTaxes'],
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'stop',
  });
  expect(saved.definedNames.model).toEqual(
    expect.arrayContaining([
      { name: 'AccountCategories', ranges: ["'Panduan Pengisian'!$E$4:$E$6"] },
      { name: 'AccountTaxes', ranges: ["'Panduan Pengisian'!$F$4"] },
    ])
  );
  expect(sheet.getCell('D6').dataValidation.formulae).toEqual(['"Ya,Tidak"']);
  const guide = saved.getWorksheet('Panduan Pengisian');
  expect(guide.getColumn('E').hidden).toBe(true);
  expect(guide.getColumn('F').hidden).toBe(true);
  expect(['E4', 'E5', 'E6'].map((address) => guide.getCell(address).value)).toEqual([
    '1-XXXX Kas & Bank',
    '6-XXXX Beban Operasional',
    '1-XXXX Aktiva Tetap',
  ]);
  expect(saved.getWorksheet('Category Reference')).toBeUndefined();
  expect(saved.getWorksheet('Tax Reference')).toBeUndefined();
  expect(saved.worksheets.map((worksheet) => worksheet.name)).toEqual([
    'Template Akun',
    'Panduan Pengisian',
    'Referensi Akun',
  ]);
  expect(guide.getCell('F4').value).toBe('PPN 11%');
  readFile.mockReturnValue(bytes);
  await expect(service.importAccount(file, 'site-a', 'actor')).rejects.toThrow('File belum berisi');
  templateInput.forEach((value, index) => {
    sheet.getCell(7, index + 1).value = value;
  });
  sheet.getCell('E7').value = 'PPN 11%';
  readFile.mockReturnValue(await saved.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'correctData')[0]).toMatchObject({
    accountNumber: '1-19001',
    rowNumber: 7,
    category: 'category-KB',
    categoryID: 'KB',
    categoryName: 'Kas & Bank',
    defaultTax: 'tax-ppn',
    defaultTaxName: 'PPN 11%',
  });
  expect(part(preview, 'summary')).toMatchObject({ totalRows: 1, canImport: true });
  await service.confirmImportAccount(undefined, 'site-a', {
    file,
    previewToken: part(preview, 'summary').previewToken,
    performedBy: 'actor',
  });
  expect(service.createAccount).toHaveBeenCalledWith(
    expect.objectContaining({ category: 'category-KB', defaultTax: 'tax-ppn' }),
    session
  );
});

test('account references list every active account, flag eligible heads, and a selected head round-trips through import', async () => {
  const chain = Array.from({ length: 5 }, (_, index) => ({
    _id: `depth-${index + 1}`,
    accountNumber: `1-${10000 + index * 10}`,
    name: `Kas tingkat ${index + 1}`,
    category: 'category-KB',
    subAccount: index < 4 ? [`depth-${index + 2}`] : [],
  }));
  const accounts = [
    ...chain,
    { _id: 'available', accountNumber: '1-10050', name: 'Kas tersedia', category: 'category-KB' },
    { _id: 'archived', accountNumber: '1-10060', name: 'Kas arsip', category: 'category-KB', isArchived: true },
    { _id: 'posted', accountNumber: '1-10070', name: 'Kas terpakai jurnal', category: 'category-KB' },
    { _id: 'mapped', accountNumber: '1-10080', name: 'Kas terpakai mapping', category: 'category-KB' },
  ];
  Account.find.mockImplementation(({ site }) => query(site === 'site-a' ? accounts : []));
  JournalTransactionDetail.distinct.mockResolvedValue(['posted']);
  findReferencesTo.mockResolvedValue(new Map([['mapped', [{ model: 'AccountMapping' }]]]));
  describeReferences.mockReturnValue('Pengaturan akun default');

  const bytes = await service.downloadImportTemplate('site-a');
  expect(Account.find).toHaveBeenCalledWith({ site: 'site-a' }, 'accountNumber name category subAccount isArchived');
  const candidateIds = accounts.filter((account) => !account.isArchived).map((account) => account._id);
  expect(JournalTransactionDetail.distinct).toHaveBeenCalledWith('account', { account: { $in: candidateIds } });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const reference = workbook.getWorksheet('Referensi Akun');
  expect(reference.getRow(1).values.slice(1, 6)).toEqual([
    'Nomor Akun',
    'Nama Akun',
    'Kategori',
    'Bisa Jadi Induk',
    'Alasan Tidak Bisa Jadi Induk',
  ]);
  // Archived accounts are left out; every other account is listed as a reference.
  expect(reference.getColumn('A').values.slice(2)).toEqual([
    '1-10000',
    '1-10010',
    '1-10020',
    '1-10030',
    '1-10040',
    '1-10050',
    '1-10070',
    '1-10080',
  ]);
  expect(reference.getRow(2).values.slice(1, 5)).toEqual(['1-10000', 'Kas tingkat 1', '1-XXXX Kas & Bank', 'Ya']);
  const rowOf = (number) => reference.getColumn('A').values.indexOf(number);
  expect(reference.getRow(rowOf('1-10040')).values.slice(4, 6)).toEqual(['Tidak', 'Melebihi 5 level']);
  expect(reference.getRow(rowOf('1-10070')).values.slice(4, 6)).toEqual(['Tidak', 'Sudah diposting']);
  expect(reference.getRow(rowOf('1-10080')).values.slice(4, 6)).toEqual(['Tidak', 'Dipakai Pengaturan akun default']);
  expect(reference.getColumn('G').values.slice(2)).toEqual(['1-10000', '1-10010', '1-10020', '1-10030', '1-10050']);
  expect(reference.getColumn('G').hidden).toBe(true);
  expect(reference.getCell('A2').numFmt).toBe('@');
  expect(reference.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
  expect(reference.autoFilter).toBe('A1:E1');
  expect(workbook.definedNames.model).toEqual(
    expect.arrayContaining([{ name: 'ImportHeadAccounts', ranges: ["'Referensi Akun'!$G$2:$G$6"] }])
  );
  const sheet = workbook.getWorksheet('Template Akun');
  expect(sheet.getCell('G5005').dataValidation).toMatchObject({
    type: 'list',
    formulae: ['ImportHeadAccounts'],
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'warning',
  });
  templateInput.forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  sheet.getCell('G6').value = reference.getCell('A2').value;
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ canImport: true, totalRows: 1 });
  expect(part(preview, 'correctData')[0]).toMatchObject({ headAccountNumber: '1-10000', headAccountId: 'depth-1' });
  expect(service.createAccount).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('head references can be empty while new parent accounts in the same workbook remain valid', async () => {
  const bytes = await service.downloadImportTemplate('site-a');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  expect(workbook.getWorksheet('Referensi Akun').getCell('A2').value).toBeNull();
  const sheet = workbook.getWorksheet('Template Akun');
  [
    ['1-XXXX Kas & Bank', '1-19000', 'Kas induk baru', 'Tidak', '', '', ''],
    templateInput.slice(0, 6).concat('1-19000'),
  ].forEach((values, row) => {
    values.forEach((value, col) => {
      sheet.getCell(row + 6, col + 1).value = value;
    });
  });
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ canImport: true, totalRows: 2 });
  expect(part(preview, 'correctData')[1]).toMatchObject({ headAccountNumber: '1-19000', headAccountId: null });
  expect(JournalTransactionDetail.distinct).not.toHaveBeenCalled();
});

test('styled template errors and formulas point to the entered row and cannot be approved', async () => {
  const workbook = createTemplateWorkbook();
  const sheet = workbook.getWorksheet('Template Akun');
  templateInput.forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  sheet.getCell('F6').value = { formula: '1+1', result: 2 };
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'wrongData')[0]).toMatchObject({ item: { rowNumber: 6 }, errorItem: ['desc'] });
  expect(part(preview, 'wrongMessages').flat()[0]).toContain('Baris 6,');
  expect(part(preview, 'summary')).toMatchObject({ canImport: false, previewToken: null });
});

test('styled template rejects duplicate headers instead of silently reading the wrong column', async () => {
  const workbook = createTemplateWorkbook();
  const sheet = workbook.getWorksheet('Template Akun');
  sheet.getCell('H5').value = 'Account Number';
  templateInput.forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  await expect(service.importAccount(file, 'site-a', 'actor')).rejects.toThrow('Kolom ganda');
});

test.each([
  ['Template Akun', ['Kategori *', 'Nomor Akun *', 'Nama Akun *'], ['1-XXXX Kas & Bank', '1-19001', 'Kas baru']],
  ['Account Template', ['Category *', 'Account Number *', 'Account Name *'], ['Kas & Bank', '1-19001', 'Kas baru']],
  ['Accounts', [...headers, 'Category Name', 'Balance'], [...input[0], 'Kas & Bank', 1000]],
])('retains %s compatibility for preview and commit', async (sheetName, columnHeaders, values) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Petunjuk saja']]), 'Petunjuk');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([columnHeaders, values]), sheetName);
  // Both named templates take precedence over instructions; an old export remains readable as the first sheet.
  if (sheetName === 'Accounts') workbook.SheetNames.reverse();
  readFile.mockReturnValue(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ totalRows: 1, validRows: 1, canImport: true });
  expect(part(preview, 'correctData')[0]).toMatchObject({
    accountNumber: '1-19001',
    categoryID: 'KB',
    category: 'category-KB',
    rowNumber: 2,
  });
  await service.confirmImportAccount(undefined, 'site-a', {
    file,
    previewToken: part(preview, 'summary').previewToken,
    performedBy: 'actor',
  });
  expect(service.createAccount).toHaveBeenCalledWith(
    expect.objectContaining({ accountNumber: '1-19001', category: 'category-KB' }),
    session
  );
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
});

test('localized template reports duplicate numbers and missing heads at their actual rows without approval', async () => {
  const workbook = createTemplateWorkbook();
  const sheet = workbook.getWorksheet('Template Akun');
  [
    ['Kas & Bank', '1-19001', 'Kas A', 'Tidak', '', '', ''],
    ['Kas & Bank', '1-19001', 'Kas B', 'Tidak', '', '', ''],
    ['Kas & Bank', '1-19002', 'Kas C', 'Tidak', '', '', '1-99999'],
  ].forEach((values, row) => {
    values.forEach((value, col) => {
      sheet.getCell(row + 6, col + 1).value = value;
    });
  });
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'wrongMessages')).toEqual([
    ['Baris 6, Nomor akun ganda di dalam file.'],
    ['Baris 7, Nomor akun ganda di dalam file.'],
    ['Baris 8, Nomor akun induk tidak ditemukan.'],
  ]);
  expect(part(preview, 'wrongData')).toMatchObject([
    { item: { rowNumber: 6, accountNumber: '1-19001' }, errorItem: ['accountNumber'] },
    { item: { rowNumber: 7, accountNumber: '1-19001' }, errorItem: ['accountNumber'] },
    { item: { rowNumber: 8, headAccountNumber: '1-99999' }, errorItem: ['headAccountNumber'] },
  ]);
  expect(part(preview, 'summary')).toMatchObject({ validRows: 0, invalidRows: 3, canImport: false, previewToken: null });
  expect(service.createAccount).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test.each([
  ['unknown category', 'Kategori bebas', '', 'categoryID'],
  ['category code under the new header', 'KB', '', 'categoryID'],
  ['wrong prefix in the category choice', '2-XXXX Kas & Bank', '', 'categoryID'],
  ['unknown prefixed category', '1-XXXX Kategori bebas', '', 'categoryID'],
  ['missing category', '', '', 'categoryID'],
  ['unknown tax', 'Kas & Bank', 'Pajak bebas', 'defaultTax'],
])('rejects %s even when spreadsheet validation is bypassed', async (_, category, tax, field) => {
  setRows([[category, '1-19001', 'Kas proyek', tax]], ['Category', 'Account Number', 'Account Name', 'Default Tax']);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'wrongData')[0].errorItem).toContain(field);
  expect(part(preview, 'summary')).toMatchObject({ canImport: false, previewToken: null });
  expect(service.createAccount).not.toHaveBeenCalled();
});

test('validates hierarchy by resolved category when names use different casing', async () => {
  setRows(
    [
      ['1-XXXX Kas & Bank', '1-19000', 'Kas induk', ''],
      ['kas & bank', '1-19001', 'Kas anak', '1-19000'],
      ['6-XXXX Beban Operasional', '6-19001', 'Beban anak', '1-19000'],
    ],
    ['Category', 'Account Number', 'Account Name', 'Head Account Number']
  );
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ validRows: 2, invalidRows: 1, canImport: false });
  expect(part(preview, 'wrongData')[0]).toMatchObject({
    item: { accountNumber: '6-19001' },
    errorItem: ['headAccountNumber'],
  });
});

test('a site without tax settings has no tax choices and rejects tax from another site', async () => {
  Tax.find.mockImplementation(({ site }) => query(site === 'other-site' ? [{ name: 'PPN 11%', taxCode: 'PPN11' }] : []));
  const bytes = await service.downloadImportTemplate('site-a');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  expect(workbook.getWorksheet('Panduan Pengisian').getCell('F4').value).toBeNull();
  const sheet = workbook.getWorksheet('Template Akun');
  templateInput.forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const noTaxPreview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(noTaxPreview, 'summary').canImport).toBe(true);
  sheet.getCell('E6').value = 'PPN 11%';
  readFile.mockReturnValue(await workbook.xlsx.writeBuffer());
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'wrongData')[0].errorItem).toContain('defaultTax');
  expect(part(preview, 'summary').canImport).toBe(false);
  expect(Tax.find.mock.calls.every(([filter]) => filter.site === 'site-a')).toBe(true);
  await expect(service.downloadImportTemplate()).rejects.toThrow('ID site wajib diisi.');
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
  ['short dashed code', [['1-1', 'Kas', 'KB']], 'accountNumber'],
  ['trailing code whitespace', [['1-19702 ', 'Kas', 'KB']], 'accountNumber'],
  ['leading code whitespace', [[' 1-19702', 'Kas', 'KB']], 'accountNumber'],
  ['overlong name', [['1-19001', 'a'.repeat(256), 'KB']], 'name'],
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
  expect(part(preview, 'wrongMessages').flat()).toEqual([
    'Baris 2, Nama akun wajib diisi.',
    'Baris 3, akun induk 1-19001 memiliki kesalahan pada file.',
    'Baris 4, akun induk 1-19002 memiliki kesalahan pada file.',
  ]);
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

test('accepts the 255-character name boundary and legacy compact codes without truncating', async () => {
  setRows([['1101', 'a'.repeat(255), 'KB']]);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary').canImport).toBe(true);
  expect(part(preview, 'correctData')[0].name).toHaveLength(255);
});

test.each(['createAccount', 'updateAccount'])('%s uses the same name bounds as preview', (operation) => {
  const schema = accountValidation[operation].body;
  const payload = { name: 'a'.repeat(255), accountNumber: '1-19702' };
  expect(schema.validate(payload).error).toBeUndefined();
  expect(schema.validate({ ...payload, name: 'a'.repeat(256) }).error.message).toContain('255');
  expect(schema.validate({ ...payload, name: 'a'.repeat(300) }).error.message).toContain('255');
});

test('mixed valid and invalid rows retain row messages but cannot get commit approval', async () => {
  setRows([
    ['1-19001', 'Kas valid', 'KB'],
    ['1-19002', '', 'KB'],
  ]);
  const preview = await service.importAccount(file, 'site-a', 'actor');
  expect(part(preview, 'summary')).toMatchObject({ validRows: 1, invalidRows: 1, canImport: false, previewToken: null });
  expect(part(preview, 'wrongMessages')[1]).toEqual(['Baris 3, Nama akun wajib diisi.']);
  await expect(
    service.confirmImportAccount(part(preview, 'correctData'), 'site-a', {
      performedBy: 'actor',
      previewToken: null,
    })
  ).rejects.toThrow('Pratinjau tidak valid');
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(service.createAccount).not.toHaveBeenCalled();
});

describe('COA CSV import', () => {
  const csvFile = { ...file, originalname: 'akun.csv', mimetype: 'text/csv' };
  const csv = (source) => readFile.mockReturnValue(Buffer.from(source, 'utf8'));

  test('accepts category names and configured default taxes using the current template columns', async () => {
    Tax.find.mockReturnValue(query([{ _id: 'tax-ppn', name: 'PPN 11%', taxCode: 'PPN11' }]));
    csv('Category,Account Number,Account Name,Default Tax\nKas & Bank,1-19001,Kas proyek,PPN 11%\n');
    const preview = await service.importAccount(csvFile, 'site-a', 'actor');
    expect(part(preview, 'summary').canImport).toBe(true);
    expect(part(preview, 'correctData')[0]).toMatchObject({ category: 'category-KB', defaultTax: 'tax-ppn' });
  });

  test.each([',', ';'])(
    'localized CSV headers retain tax, contra and hierarchy on %s-delimited commit',
    async (delimiter) => {
      Tax.find.mockReturnValue(query([{ _id: 'tax-ppn', name: 'PPN 11%', taxCode: 'PPN11' }]));
      Account.findOne.mockReturnValue(query({ _id: 'parent' }));
      csv(
        [
          [
            'Kategori',
            'Nomor Akun',
            'Nama Akun',
            'Akun Kontra (Ya/Tidak)',
            'Pajak Default',
            'Keterangan',
            'Nomor Akun Induk',
          ],
          ['Kas & Bank', '1-19001', 'Kas kontra', 'Ya', 'PPN 11%', 'Keterangan impor', '1-19000'],
          ['Kas & Bank', '1-19000', 'Kas induk', 'Tidak', '', '', ''],
        ]
          .map((row) => row.join(delimiter))
          .join('\n')
      );
      const preview = await service.importAccount(csvFile, 'site-a', 'actor');
      expect(part(preview, 'summary')).toMatchObject({ validRows: 2, invalidRows: 0, canImport: true });
      await service.confirmImportAccount(undefined, 'site-a', {
        file: csvFile,
        previewToken: part(preview, 'summary').previewToken,
        performedBy: 'actor',
      });
      expect(service.createAccount).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ accountNumber: '1-19000', isContra: false, defaultTax: null }),
        session
      );
      expect(service.createAccount).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          accountNumber: '1-19001',
          category: 'category-KB',
          isContra: true,
          defaultTax: 'tax-ppn',
          desc: 'Keterangan impor',
          headAccountId: 'parent',
        }),
        session
      );
      expect(session.commitTransaction).toHaveBeenCalledTimes(1);
    }
  );

  test.each([',', ';'])('previews and commits a %s-delimited UTF-8 CSV with BOM and quoted text', async (delimiter) => {
    csv(
      `\uFEFFAccount Number${delimiter}Account Name${delimiter}Category ID\r\n1-19001${delimiter}"Kas, proyek; café"${delimiter}KB\r\n`
    );
    const preview = await service.importAccount(csvFile, 'site-a', 'actor');
    expect(part(preview, 'summary')).toMatchObject({ canImport: true, validRows: 1, previewToken: expect.any(String) });
    expect(part(preview, 'correctData')[0]).toMatchObject({
      accountNumber: '1-19001',
      name: 'Kas, proyek; café',
      rowNumber: 2,
    });
    await service.confirmImportAccount(undefined, 'site-a', {
      file: csvFile,
      previewToken: part(preview, 'summary').previewToken,
      performedBy: 'actor',
    });
    expect(service.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ accountNumber: '1-19001', name: 'Kas, proyek; café' }),
      session
    );
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  });

  test('matches reordered headers and preserves blank-row positions and compact codes', async () => {
    csv('Nama Akun,Kode Kategori,Kode Akun\n\nKas proyek,KB,1101\n');
    const preview = await service.importAccount(csvFile, 'site-a', 'actor');
    expect(part(preview, 'correctData')[0]).toMatchObject({ accountNumber: '1101', rowNumber: 3 });
    expect(part(preview, 'summary')).toMatchObject({ totalRows: 1, canImport: true });
  });

  test('keeps validation and all-or-nothing preview for CSV', async () => {
    csv(
      'Account Number,Account Name,Category ID\n1-19001,Kas valid,KB\n1-1,Kas salah,KB\n1-19002 ,Kas spasi,KB\n1-19003,,KB\n'
    );
    const preview = await service.importAccount(csvFile, 'site-a', 'actor');
    expect(part(preview, 'summary')).toMatchObject({ validRows: 1, invalidRows: 3, canImport: false, previewToken: null });
    expect(part(preview, 'wrongMessages').flat().join(' ')).toContain('Baris 3,');
    expect(service.createAccount).not.toHaveBeenCalled();
  });

  test('rejects a changed CSV after preview without creating accounts', async () => {
    csv('Account Number,Account Name,Category ID\n1-19001,Kas awal,KB\n');
    const preview = await service.importAccount(csvFile, 'site-a', 'actor');
    csv('Account Number,Account Name,Category ID\n1-19001,Kas diubah,KB\n');
    await expect(
      service.confirmImportAccount(undefined, 'site-a', {
        file: csvFile,
        previewToken: part(preview, 'summary').previewToken,
        performedBy: 'actor',
      })
    ).rejects.toThrow('Pratinjau tidak valid');
    expect(service.createAccount).not.toHaveBeenCalled();
  });

  test('rejects invalid UTF-8 rather than silently changing an account name', async () => {
    readFile.mockReturnValue(
      Buffer.concat([
        Buffer.from('Account Number,Account Name,Category ID\n1-19001,Kas '),
        Buffer.from([0xff]),
        Buffer.from(',KB\n'),
      ])
    );
    await expect(service.importAccount(csvFile, 'site-a', 'actor')).rejects.toThrow('CSV UTF-8');
    expect(service.createAccount).not.toHaveBeenCalled();
  });

  test.each([
    'Account Number,Account Name,Category ID\n1-19001,"unclosed,KB',
    'Nomor,Nama,Kategori\n1-19001,Kas,KB\n',
    'Account Number,Account Name,Category ID\n',
  ])('rejects malformed, wrong-header or empty CSV', async (source) => {
    csv(source);
    await expect(service.importAccount(csvFile, 'site-a', 'actor')).rejects.toMatchObject({ statusCode: 400 });
    expect(service.createAccount).not.toHaveBeenCalled();
  });
});

describe('account reset preflight', () => {
  test('queries only active journals of the current site and never starts a write transaction', async () => {
    await expect(service.getAccountResetStatus('site-a')).resolves.toEqual({ canReset: true, reason: null });
    expect(JournalTransaction.findOne).toHaveBeenCalledWith({ site: 'site-a', deleted: false });
    expect(JournalTransactionDetail.findOne).toHaveBeenCalledWith({ site: 'site-a', deleted: false });
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  test.each(['header', 'detail'])('blocks on a site journal %s', async (kind) => {
    const model = kind === 'header' ? JournalTransaction : JournalTransactionDetail;
    model.findOne.mockReturnValue(query({ _id: 'journal' }));
    await expect(service.getAccountResetStatus('site-a')).resolves.toMatchObject({
      canReset: false,
      reason: expect.any(String),
    });
    await expect(service.resetAccount('site-a')).rejects.toMatchObject({ statusCode: 400 });
    expect(Account.find).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalledTimes(1);
    expect(session.commitTransaction).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  test('another site journal does not block an empty site', async () => {
    JournalTransactionDetail.findOne.mockImplementation((filter) =>
      query(filter?.site === 'site-a' ? null : { _id: 'other-site' })
    );
    jest.spyOn(service, 'migrateAccount').mockResolvedValue(undefined);
    await expect(service.resetAccount('site-a')).resolves.toMatchObject({ deletedAccountsCount: 0 });
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  });

  test('commit rechecks after a formerly successful preflight', async () => {
    await expect(service.getAccountResetStatus('site-a')).resolves.toMatchObject({ canReset: true });
    JournalTransaction.findOne.mockReturnValue(query({ _id: 'new-journal' }));
    await expect(service.resetAccount('site-a')).rejects.toMatchObject({ statusCode: 400 });
    expect(Account.find).not.toHaveBeenCalled();
    expect(session.commitTransaction).not.toHaveBeenCalled();
  });

  test('requires an explicit site rather than running an unscoped query', async () => {
    await expect(service.getAccountResetStatus(null)).rejects.toThrow('Site ID');
    expect(JournalTransaction.findOne).not.toHaveBeenCalled();
  });
});
