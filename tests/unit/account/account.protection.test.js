jest.mock('mongoose', () => ({ default: { startSession: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({
  Account: { find: jest.fn(), findOne: jest.fn(), updateMany: jest.fn(), isAccountNumberExist: jest.fn() },
}));
jest.mock('../../../src/modules/account/accountDraft.model', () => ({ AccountDraft: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/account/accountDraftLog.model', () => ({ AccountDraftLog: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.service', () => ({ findByCategoryID: jest.fn() }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: {} }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: {} }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/journal', () => ({
  model: { JournalTransaction: { find: jest.fn() } },
  modelDetail: { JournalTransactionDetail: { findOne: jest.fn(), aggregate: jest.fn() } },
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
const { Account } = require('../../../src/modules/account/account.model');
const { AccountDraft } = require('../../../src/modules/account/accountDraft.model');
const {
  modelDetail: { JournalTransactionDetail },
  model: { JournalTransaction },
} = require('../../../src/modules/journal');
const { findReferencesTo, describeReferences } = require('../../../src/modules/account/account.references');
const service = require('../../../src/modules/account/account.service');

const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
  then: (resolve) => Promise.resolve(value).then(resolve),
});
const leaf = { _id: 'leaf', id: 'leaf', name: 'Kas', subAccount: [], save: jest.fn() };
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
  Account.find.mockReturnValue(query([leaf]));
  Account.findOne.mockReturnValue(query(null));
  AccountDraft.findOne.mockReturnValue(query(null));
  JournalTransaction.find.mockReturnValue(query([]));
  JournalTransactionDetail.findOne.mockReturnValue(query(null));
  JournalTransactionDetail.aggregate.mockReturnValue(query([]));
  findReferencesTo.mockResolvedValue(new Map());
  describeReferences.mockImplementation((refs) => (refs.length ? 'Kontak: "Pelanggan A" (diarsipkan)' : ''));
});

test('bulk deletion blocks child linked only through headAccount and never writes', async () => {
  Account.findOne.mockReturnValue(query({ _id: 'child', headAccount: 'leaf' }));
  await expect(service.deleteAccountByIds(['leaf'], 'demo')).rejects.toThrow(/sub-akun aktif/);
  expect(Account.findOne).toHaveBeenCalledWith(
    expect.objectContaining({ $or: expect.arrayContaining([{ headAccount: 'leaf' }]) })
  );
  expect(Account.updateMany).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
});

test('mixed bulk selection is atomic when any account has journal history', async () => {
  Account.find.mockReturnValue(query([leaf, { _id: 'second', name: 'Bank' }]));
  JournalTransactionDetail.findOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query({ _id: 'journal' }));
  await expect(service.deleteAccountByIds(['leaf', 'second'], 'demo')).rejects.toThrow(/riwayat jurnal/);
  expect(Account.updateMany).not.toHaveBeenCalled();
});

test('unused leaf deletes and detaches only selected ids inside session', async () => {
  await service.deleteAccountByIds(['leaf'], 'demo');
  expect(Account.updateMany).toHaveBeenLastCalledWith(
    { _id: { $in: ['leaf'] } },
    expect.objectContaining({ deleted: true }),
    { session }
  );
  expect(session.commitTransaction).toHaveBeenCalled();
});

test('active named references block deletion', async () => {
  findReferencesTo.mockResolvedValue(new Map([['leaf', [{ model: 'Contact' }]]]));
  await expect(service.deleteAccountByIds(['leaf'], 'demo')).rejects.toThrow(/Pelanggan A/);
  expect(Account.updateMany).not.toHaveBeenCalled();
});

test.each(['child', 'balance', 'reference'])('archive blocks %s', async (reason) => {
  Account.findOne
    .mockReturnValueOnce(query({ ...leaf, isArchived: false }))
    .mockReturnValue(query(reason === 'child' ? { _id: 'child' } : null));
  if (reason === 'balance') JournalTransactionDetail.aggregate.mockReturnValue(query([{ debit: 0.0001, credit: 0 }]));
  if (reason === 'reference') findReferencesTo.mockResolvedValue(new Map([['leaf', [{ model: 'Contact' }]]]));
  await expect(service.archiveAccount('leaf', 'demo')).rejects.toThrow(/tidak dapat diarsipkan/);
  expect(leaf.save).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
});

test('unarchive remains possible even if an old reference exists', async () => {
  Account.findOne.mockReturnValue(query({ ...leaf, isArchived: true }));
  await service.archiveAccount('leaf', 'demo');
  expect(leaf.save).toHaveBeenCalledWith({ session });
  expect(findReferencesTo).not.toHaveBeenCalled();
});

test('partial update cannot leave a restricted account without access', async () => {
  Account.findOne.mockReturnValue(query({ ...leaf, isAllUser: false, allowedUsers: ['u'], allowedRoles: [] }));
  await expect(service.updateAccountById('leaf', { allowedUsers: [] }, 'demo')).rejects.toThrow(/minimal satu/);
  expect(leaf.save).not.toHaveBeenCalled();
});

test('new duplicate name is rejected by site before create', async () => {
  Account.findOne.mockReturnValue(query({ accountNumber: '1-10001' }));
  await expect(service.createAccount({ name: 'Kas', site: 'demo' })).rejects.toThrow(/sudah dipakai/);
  expect(Account.findOne).toHaveBeenCalledWith(expect.objectContaining({ site: 'demo', deleted: false }));
});

test('replaced opening history alone no longer blocks deleting an unlocked unused leaf', async () => {
  JournalTransaction.find.mockReturnValue(query([{ _id: 'old-opening', transactionDetail: ['old', 'reverse'] }]));
  await service.deleteAccountByIds(['leaf'], 'demo');
  expect(JournalTransactionDetail.findOne).toHaveBeenCalledWith({ account: 'leaf', _id: { $nin: ['old', 'reverse'] } });
  expect(session.commitTransaction).toHaveBeenCalled();
});
