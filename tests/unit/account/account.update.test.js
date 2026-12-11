jest.mock('mongoose', () => ({ default: { startSession: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({
  Account: { find: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() },
}));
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
const { Account } = require('../../../src/modules/account/account.model');
const { updateAccountById } = require('../../../src/modules/account/account.service');
const { updateAccount } = require('../../../src/modules/account/account.validations');

const accountId = '507f1f77bcf86cd799439011';
const headId = '507f1f77bcf86cd799439012';
const site = 'site-a';
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});
let session;
let account;
let head;

beforeEach(() => {
  jest.resetAllMocks();
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  account = {
    _id: accountId,
    id: accountId,
    name: 'Kas lama',
    headAccount: headId,
    level: 'sub',
    subAccount: ['child-a'],
    save: jest.fn().mockResolvedValue(undefined),
  };
  head = { _id: headId, id: headId };
  mongoose.startSession.mockResolvedValue(session);
  Account.findOne.mockImplementation((filter) => {
    if (filter.name) return query(null);
    return query(filter.subAccount ? head : account);
  });
  Account.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

test.each([
  ['omitted', {}],
  ['null', { headAccountId: null }],
])('%s headAccountId detaches the account while preserving its children', async (_, hierarchy) => {
  await updateAccountById(accountId, { name: 'Kas baru', ...hierarchy }, site);

  expect(account.save).toHaveBeenCalledWith({ session });
  expect(Account.updateOne.mock.calls).toEqual([
    [{ _id: headId }, { $pull: { subAccount: accountId } }, { session }],
    [{ _id: accountId }, { $set: { headAccount: null, level: 'master' } }, { session }],
  ]);
  expect(account.subAccount).toEqual(['child-a']);
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  expect(session.abortTransaction).not.toHaveBeenCalled();
});

test('sending the existing head id keeps the relationship during an ordinary edit', async () => {
  await updateAccountById(accountId, { name: 'Kas baru', headAccountId: headId }, site);
  expect(account.save).toHaveBeenCalledWith({ session });
  expect(Account.updateOne).not.toHaveBeenCalled();
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
});

test('omitting the head id on a locked account still permits detaching it', async () => {
  account.isLocked = true;
  await updateAccountById(accountId, {}, site);
  expect(Account.updateOne).toHaveBeenCalledWith(
    { _id: accountId },
    { $set: { headAccount: null, level: 'master' } },
    { session }
  );
  expect(account.save).not.toHaveBeenCalled();
});

test('a standalone account stays standalone without changing its children', async () => {
  head = null;
  account.headAccount = null;
  account.level = 'master';
  await updateAccountById(accountId, {}, site);
  expect(Account.updateOne).not.toHaveBeenCalled();
  expect(account.subAccount).toEqual(['child-a']);
});

test('a failed detach rolls back the edit and releases the session', async () => {
  Account.updateOne.mockRejectedValueOnce(new Error('write failed'));
  await expect(updateAccountById(accountId, { name: 'Kas baru' }, site)).rejects.toThrow('write failed');
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  expect(session.commitTransaction).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test.each([
  [{}, null],
  [{ headAccountId: null }, null],
  [{ headAccountId: headId }, headId],
])('validates the update hierarchy %j', (body, expectedHeadId) => {
  const { error, value } = updateAccount.body.validate(body);
  expect(error).toBeUndefined();
  expect(value.headAccountId).toBe(expectedHeadId);
});

test('rejects an invalid head id instead of detaching the account', () => {
  expect(updateAccount.body.validate({ headAccountId: '' }).error).toBeDefined();
});
