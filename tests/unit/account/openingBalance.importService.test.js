jest.mock('../../../src/modules/account/account.model', () => ({
  Account: { find: jest.fn(), updateMany: jest.fn(), bulkWrite: jest.fn() },
}));
jest.mock('../../../src/modules/account/accountDraft.model', () => ({
  AccountDraft: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'opening-input-test' } }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn().mockResolvedValue(3) }));
const ExcelJS = require('exceljs');
const { Account } = require('../../../src/modules/account/account.model');
const { AccountDraft } = require('../../../src/modules/account/accountDraft.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { readFile, removeFile } = require('../../../src/utils/multer');
const service = require('../../../src/modules/account/openingBalance.importService');

const id = (n) => String(n).padStart(24, '0');
const accounts = [
  { _id: id(1), accountNumber: '1-10001', name: 'Kas', debit: 20, credit: 0, amount: 999 },
  { _id: id(2), accountNumber: '3-10000', name: 'Ekuitas', credit: 20 },
];
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const file = { path: '/uploads/opening.csv', originalname: 'opening.csv' };
beforeEach(() => {
  jest.clearAllMocks();
  Account.find.mockReturnValue(query(accounts));
  AccountDraft.findOne.mockReturnValue(query({ publishedDate: '2026-12-01', accounts: [] }));
  readFile.mockReturnValue(Buffer.from('Nomor Akun,Debit,Kredit\n1-10001,50.25,\n'));
});
const noWrites = () => {
  expect(Account.updateMany).not.toHaveBeenCalled();
  expect(Account.bulkWrite).not.toHaveBeenCalled();
  expect(AccountDraft.create).not.toHaveBeenCalled();
};

test('preview/apply are read-only, full replacement is repeatable and currency inputs are not rounded for the editor', async () => {
  const preview = await service.previewImport(file, 'site', 'actor');
  expect(preview).toMatchObject({ canApply: true, canImport: true, totalRows: 1, invalidRows: 0 });
  const first = await service.applyImport(file, 'site', 'actor', preview.previewToken);
  const second = await service.applyImport(file, 'site', 'actor', preview.previewToken);
  expect(second).toEqual(first);
  expect(first).toMatchObject({
    replaceAll: true,
    applied: 1,
    balances: [
      { account: id(1), debit: 50.25, credit: 0 },
      { account: id(2), debit: 0, credit: 0 },
    ],
  });
  expect(assertPostableAccounts).toHaveBeenCalledWith([id(1)], { force: true });
  expect(removeFile).toHaveBeenCalledTimes(3);
  noWrites();
});

test('mixed valid and invalid rows never receive an apply token', async () => {
  readFile.mockReturnValue(Buffer.from('Nomor Akun,Debit,Kredit\n1-10001,50,\nnot-site-account,10,\n'));
  const preview = await service.previewImport(file, 'site', 'actor');
  expect(preview).toMatchObject({ canApply: false, previewToken: null, invalidRows: 1 });
  expect(preview.rows[1]).toMatchObject({ rowNumber: 3, errors: [expect.objectContaining({ field: 'accountNumber' })] });
  await expect(service.applyImport(file, 'site', 'actor', preview.previewToken)).rejects.toThrow('Pratinjau tidak valid');
  noWrites();
});

test.each(['actor', 'site', 'file', 'hierarchy', 'eligible-list'])(
  'apply rejects changed %s and leaves saved bookkeeping untouched',
  async (change) => {
    const preview = await service.previewImport(file, 'site', 'actor');
    if (change === 'file') readFile.mockReturnValue(Buffer.from('Nomor Akun,Debit,Kredit\n1-10001,40,\n'));
    if (change === 'hierarchy') Account.find.mockReturnValue(query([{ ...accounts[0], subAccount: [id(2)] }, accounts[1]]));
    if (change === 'eligible-list')
      Account.find.mockReturnValue(query([...accounts, { _id: id(3), accountNumber: '2-10001', name: 'Hutang' }]));
    await expect(
      service.applyImport(
        file,
        change === 'site' ? 'other-site' : 'site',
        change === 'actor' ? 'other-actor' : 'actor',
        preview.previewToken
      )
    ).rejects.toThrow();
    noWrites();
  }
);

test('download uses unsaved editor balances, not stored snapshot or ledger amount', async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await service.getTemplateBuffer('site', [{ account: id(1), debit: 12.34, credit: 0 }]));
  expect(workbook.getWorksheet('Template Saldo Awal').getCell('B6').value).toBe(12.34);
  expect(workbook.getWorksheet('Template Saldo Awal').getCell('C7').value).toBe('');
  expect(AccountDraft.findOne).not.toHaveBeenCalled();
  noWrites();
});

test('default download reads published snapshot, a saved draft, or zeros on a fresh site', async () => {
  const values = async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await service.getTemplateBuffer('site'));
    return workbook.getWorksheet('Template Saldo Awal');
  };
  expect((await values()).getCell('B6').value).toBe(20);
  AccountDraft.findOne.mockReturnValue(query({ accounts: [{ account: id(1), debit: 8.5 }] }));
  expect((await values()).getCell('B6').value).toBe(8.5);
  AccountDraft.findOne.mockReturnValue(query(null));
  expect((await values()).getCell('B6').value).toBe('');
  noWrites();
});
