jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn(), updateMany: jest.fn() } }));
jest.mock('../../../src/modules/budget/budget.model', () => ({
  Budget: { findOne: jest.fn(), create: jest.fn(), findOneAndUpdate: jest.fn() },
}));
jest.mock('../../../src/modules/budget/budget.service', () => ({ validateLines: jest.fn().mockResolvedValue([]) }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'budget-import-test-secret' } }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn().mockResolvedValue(3) }));
const { Account } = require('../../../src/modules/account/account.model');
const { Budget } = require('../../../src/modules/budget/budget.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { readFile, removeFile } = require('../../../src/utils/multer');
const service = require('../../../src/modules/budget/budget.importService');

const accounts = [{ _id: 'income', accountNumber: '4-10001', name: 'Pendapatan', category: { categoryID: 'PDP' } }];
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const file = { path: '/uploads/budget.csv', originalname: 'budget.csv' };
const actor = { id: 'maker' };
const preview = () => service.previewImport(file, 'site', actor, 2026, 0);
const apply = (token, overrides = {}) =>
  service.applyImport(
    file,
    overrides.site || 'site',
    overrides.actor || actor,
    overrides.year || 2026,
    overrides.revision || 0,
    token
  );
beforeEach(() => {
  jest.clearAllMocks();
  Account.find.mockReturnValue(query(accounts));
  Budget.findOne.mockReturnValue(query(null));
  readFile.mockReturnValue(Buffer.from('Akun,Setahun\n4-10001,120000001'));
});
test('preview/apply are repeatable, partial inputs only, clean uploads, and never save a budget or account', async () => {
  const result = await preview();
  expect(result).toMatchObject({ canApply: true, invalidRows: 0, precision: 3 });
  const first = await apply(result.previewToken);
  expect(first).toMatchObject({ replaceAll: false, applied: 1 });
  expect(first.lines[11].amount).toBe(10000001);
  expect(await apply(result.previewToken)).toEqual(first);
  expect(Budget.create).not.toHaveBeenCalled();
  expect(Budget.findOneAndUpdate).not.toHaveBeenCalled();
  expect(Account.updateMany).not.toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledTimes(3);
  expect(assertPostableAccounts).toHaveBeenCalledWith(['income'], { force: true });
});
test.each([{ site: 'other' }, { actor: { id: 'other' } }, { year: 2027 }])(
  'token cannot be used in another context: %j',
  async (overrides) => {
    const result = await preview();
    await expect(apply(result.previewToken, overrides)).rejects.toThrow('Pratinjau tidak valid');
    expect(removeFile).toHaveBeenCalledTimes(2);
  }
);
test('requires a new preview when the bytes change', async () => {
  const result = await preview();
  readFile.mockReturnValue(Buffer.from('Akun,Setahun\n4-10001,12'));
  await expect(apply(result.previewToken)).rejects.toThrow('Pratinjau tidak valid');
});
test('requires a new preview when the same code is remapped to another account', async () => {
  const result = await preview();
  Account.find.mockReturnValue(query([{ ...accounts[0], _id: 'other-account' }]));
  await expect(apply(result.previewToken)).rejects.toThrow('Pratinjau tidak valid');
});
test('revalidates head/archived status before apply', async () => {
  const result = await preview();
  Account.find.mockReturnValue(query([{ ...accounts[0], isArchived: true }]));
  await expect(apply(result.previewToken)).rejects.toThrow('Data berubah');
});
test('invalid file exposes row errors without a token', async () => {
  readFile.mockReturnValue(Buffer.from('Akun,Setahun\n4-10001,-12'));
  const result = await preview();
  expect(result).toMatchObject({ canApply: false, invalidRows: 1, previewToken: null });
});
test('pending approval, stale revisions and another owner are rejected for template, preview and apply', async () => {
  const doc = { lines: [], revision: 2, status: 'PENDING_APPROVAL', createdBy: 'maker' };
  Budget.findOne.mockReturnValue(query(doc));
  await expect(service.previewImport(file, 'site', actor, 2026, 2)).rejects.toThrow('menunggu persetujuan');
  await expect(service.applyImport(file, 'site', actor, 2026, 2, 'token')).rejects.toThrow('menunggu persetujuan');
  await expect(service.getTemplateBuffer('site', actor, 2026)).rejects.toThrow('menunggu persetujuan');
  doc.status = 'DRAFT';
  await expect(preview()).rejects.toThrow('sudah direvisi');
  await expect(service.previewImport(file, 'site', { id: 'other' }, 2026, 2)).rejects.toThrow('Hanya pengaju');
});
test('a pending transition after preview blocks apply without writes', async () => {
  const result = await preview();
  Budget.findOne.mockReturnValue(query({ lines: [], revision: 1, status: 'PENDING_APPROVAL', createdBy: 'maker' }));
  await expect(apply(result.previewToken)).rejects.toThrow('sudah direvisi');
  expect(Budget.findOneAndUpdate).not.toHaveBeenCalled();
});
