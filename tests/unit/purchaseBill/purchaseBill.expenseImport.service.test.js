jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'pro202-local-unit-secret-never-production' } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.expense.service', () => ({
  prepareImportedExpense: jest.fn(),
  saveImportedExpense: jest.fn(),
}));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  ensureIndexes: jest.fn(),
  assertAvailable: jest.fn(),
  claim: jest.fn(),
}));
jest.mock('../../../src/modules/settingsImport/settingsImport.lock', () => ({ acquire: jest.fn() }));
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { readFile, removeFile } = require('../../../src/utils/multer');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { Account } = require('../../../src/modules/account/account.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const { Tag } = require('../../../src/modules/tag/tag.model');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const setting = require('../../../src/modules/setting/setting.service');
const expenses = require('../../../src/modules/purchaseBill/purchaseBill.expense.service');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const { definitionOf } = require('../../../src/modules/purchaseBill/purchaseBill.expenseImport.rules');
const service = require('../../../src/modules/purchaseBill/purchaseBill.expenseImport.service');

const actor = { id: '507f1f77bcf86cd799439011' };
const vendor = '507f1f77bcf86cd799439012';
const account = '507f1f77bcf86cd799439013';
const file = { path: '/local/unit-file', originalname: 'biaya.csv' };
const csv = (values = [{ name: 'Listrik' }, { name: 'Air' }]) =>
  Buffer.from(
    [
      definitionOf()
        .columns.map((column) => column.title)
        .join(';'),
      ...values.map((extra) => {
        const row = { vendor: 'PLN', date: '01/11/2026', account: '5-10001', price: 1000, description: 'Tagihan', ...extra };
        return definitionOf()
          .columns.map((column) => row[column.key] ?? '')
          .join(';');
      }),
    ].join('\n')
  );
const query = (data) => {
  const chain = { setOptions: () => chain, select: () => chain, session: () => chain, lean: async () => data };
  return chain;
};
let session;
beforeEach(() => {
  jest.clearAllMocks();
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  setting.getDecimalPrecision.mockResolvedValue(3);
  Contact.find.mockImplementation(() => query([{ _id: vendor, displayName: 'PLN' }]));
  Account.find.mockImplementation(() => query([{ _id: account, accountNumber: '5-10001', name: 'Listrik' }]));
  Tax.find.mockImplementation(() => query([]));
  Tag.find.mockImplementation(() => query([]));
  PurchaseBill.find.mockImplementation(() => query([]));
  readFile.mockReturnValue(csv());
  receipts.assertAvailable.mockResolvedValue();
  expenses.prepareImportedExpense.mockImplementation(async (payload) => ({
    _id: payload.lines[0].category,
    finalAmount: 1000,
  }));
  expenses.saveImportedExpense.mockImplementation(async (doc) => doc);
});

test('preview validates through form guards, reads precision once and never persists', async () => {
  const result = await service.previewImport(file, 'site-a', actor);
  expect(result).toMatchObject({ canImport: true, totalRows: 2, totalDocuments: 2, precision: 3 });
  expect(expenses.prepareImportedExpense).toHaveBeenCalledTimes(2);
  expect(expenses.prepareImportedExpense).toHaveBeenCalledWith(
    expect.objectContaining({ vendor, payLater: true }),
    'site-a',
    actor,
    null,
    3
  );
  expect(setting.getDecimalPrecision).toHaveBeenCalledTimes(1);
  expect(expenses.saveImportedExpense).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledWith(file.path);
});
test('template offers current references and permits account codes with server revalidation', async () => {
  const bytes = await service.getTemplateBuffer('site-a');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet('Template Biaya');
  expect(sheet.getCell('J6').dataValidation.errorStyle).toBe('warning');
  expect(workbook.getWorksheet('Referensi Penerima').getCell('A2').value).toBe('PLN');
  expect(PurchaseBill.find).not.toHaveBeenCalled();
  expect(setting.getDecimalPrecision).toHaveBeenCalledTimes(1);
});
test('commit saves every draft and the file receipt in one transaction with zero posting calls', async () => {
  const { previewToken } = await service.previewImport(file, 'site-a', actor);
  setting.getDecimalPrecision.mockClear();
  const result = await service.commitImport(file, 'site-a', actor, previewToken);
  expect(result).toMatchObject({ imported: 2, importedLines: 2, expenseStage: 'DRAFT' });
  expect(expenses.saveImportedExpense).toHaveBeenCalledTimes(2);
  expect(receipts.claim).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'EXPENSE', imported: 2, importedLines: 2, site: 'site-a', performedBy: actor.id }),
    session
  );
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  expect(session.abortTransaction).not.toHaveBeenCalled();
  expect(setting.getDecimalPrecision).toHaveBeenCalledTimes(1);
});
test('one invalid source row prevents an import token and all saves', async () => {
  readFile.mockReturnValue(csv([{ name: 'Listrik' }, { name: 'Air', price: -1 }]));
  const result = await service.previewImport(file, 'site-a', actor);
  expect(result).toMatchObject({ canImport: false, invalidRows: 1, previewToken: null });
  expect(result.rows[1]).toMatchObject({ rowNumber: 3, errors: [expect.objectContaining({ field: 'price' })] });
  expect(expenses.saveImportedExpense).not.toHaveBeenCalled();
});
test('form reference/account validation errors are attached to source rows', async () => {
  expenses.prepareImportedExpense.mockRejectedValueOnce(Object.assign(new Error('Pajak tidak aktif'), { statusCode: 400 }));
  const result = await service.previewImport(file, 'site-a', actor);
  expect(result).toMatchObject({ canImport: false, previewToken: null });
  expect(result.rows[0].errors).toEqual([expect.objectContaining({ message: 'Pajak tidak aktif' })]);
});
test('a failure halfway through saving rolls back the whole batch', async () => {
  const { previewToken } = await service.previewImport(file, 'site-a', actor);
  expenses.saveImportedExpense.mockResolvedValueOnce({ _id: 'one' }).mockRejectedValueOnce(new Error('write failed'));
  await expect(service.commitImport(file, 'site-a', actor, previewToken)).rejects.toThrow('write failed');
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  expect(session.commitTransaction).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
});
test.each(['site', 'actor', 'bytes'])('changed %s cannot reuse a preview token', async (changed) => {
  const { previewToken } = await service.previewImport(file, 'site-a', actor);
  if (changed === 'bytes') readFile.mockReturnValue(csv([{ name: 'Different' }]));
  await expect(
    service.commitImport(
      file,
      changed === 'site' ? 'site-b' : 'site-a',
      changed === 'actor' ? { id: 'other' } : actor,
      previewToken
    )
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(expenses.saveImportedExpense).not.toHaveBeenCalled();
});
test('revalidates references on commit and rejects a previously committed file', async () => {
  const { previewToken } = await service.previewImport(file, 'site-a', actor);
  Contact.find.mockImplementation(() => query([]));
  await expect(service.commitImport(file, 'site-a', actor, previewToken)).rejects.toMatchObject({ statusCode: 400 });
  expect(expenses.saveImportedExpense).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  receipts.assertAvailable.mockRejectedValueOnce(Object.assign(new Error('already imported'), { statusCode: 409 }));
  await expect(service.previewImport(file, 'site-a', actor)).rejects.toMatchObject({ statusCode: 409 });
});
