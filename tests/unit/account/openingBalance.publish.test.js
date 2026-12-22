jest.mock('mongoose', () => ({ default: { startSession: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({
  Account: { find: jest.fn(), findOne: jest.fn(), updateMany: jest.fn(), bulkWrite: jest.fn() },
}));
jest.mock('../../../src/modules/account/accountDraft.model', () => ({ AccountDraft: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/account/accountDraftLog.model', () => ({ AccountDraftLog: { create: jest.fn() } }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.service', () => ({ findByCategoryID: jest.fn() }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({
  AccountingPeriod: { findOne: jest.fn() },
}));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/cashFlow/cashFlow.model', () => ({ CashFlowConfig: {} }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/journal', () => ({
  model: { JournalTransaction: { find: jest.fn(), findOne: jest.fn() } },
  modelDetail: { JournalTransactionDetail: { findOne: jest.fn(), aggregate: jest.fn(), distinct: jest.fn() } },
  service: { voidJournalTransaction: jest.fn(), createJournalTransaction: jest.fn() },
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
const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const {
  modelDetail: { JournalTransactionDetail },
  model: { JournalTransaction },
} = require('../../../src/modules/journal');
const { findReferencesTo, describeReferences } = require('../../../src/modules/account/account.references');
const { service: journalService } = require('../../../src/modules/journal');
const { AccountingPeriod } = require('../../../src/modules/accountingPeriod/accountingPeriod.model');
const { AccountDraftLog } = require('../../../src/modules/account/accountDraftLog.model');
const service = require('../../../src/modules/account/account.service');
const { commitCashAccount: commitValidation } = require('../../../src/modules/account/account.validations');

const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
  then: (resolve) => Promise.resolve(value).then(resolve),
});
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
  AccountMapping.findOne.mockReturnValue(query({ account: 'equity' }));
  Account.find.mockReturnValue(query([]));
  Account.findOne.mockReturnValue(query(null));
  AccountDraft.findOne.mockReturnValue(query(null));
  JournalTransaction.find.mockReturnValue(query([]));
  JournalTransaction.findOne.mockReturnValue(query(null));
  AccountingPeriod.findOne.mockReturnValue(query(null));
  JournalTransactionDetail.distinct.mockReturnValue(query([]));
  journalService.voidJournalTransaction.mockResolvedValue({});
  journalService.createJournalTransaction.mockResolvedValue({});
  JournalTransactionDetail.findOne.mockReturnValue(query(null));
  JournalTransactionDetail.aggregate.mockReturnValue(query([]));
  findReferencesTo.mockResolvedValue(new Map());
  describeReferences.mockImplementation((refs) => (refs.length ? 'Kontak: "Pelanggan A" (diarsipkan)' : ''));
});

const published = () => ({ _id: 'draft', publishedDate: new Date('2026-01-01'), save: jest.fn() });
const period = '2026-02-01';

test.each([{ balances: [] }, { balances: [{ account: 'cash', debit: 0, credit: 0 }] }])(
  'initial publish rejects empty balances %j',
  async ({ balances }) => {
    await expect(service.commitCashAccount({ balances, period }, 'site', 'user')).rejects.toThrow(/kosong/);
    expect(Account.updateMany).not.toHaveBeenCalled();
    expect(session.abortTransaction).toHaveBeenCalled();
  }
);

test.each([{ balances: [] }, { balances: [{ account: 'cash', debit: 0, credit: 0 }] }])(
  'published balances can reset to zero %j',
  async ({ balances }) => {
    const draft = published();
    AccountDraft.findOne.mockReturnValue(query(draft));
    JournalTransaction.find.mockReturnValueOnce(query([{ _id: 'previous' }])).mockReturnValueOnce(
      query([
        { _id: 'previous', transactionDetail: ['old'] },
        { _id: 'reversal', transactionDetail: ['reverse'] },
      ])
    );
    JournalTransactionDetail.distinct
      .mockReturnValueOnce(query(['cash', 'operational']))
      .mockReturnValueOnce(query(['operational']));
    await service.commitCashAccount({ balances, period }, 'site', 'user');
    expect(journalService.voidJournalTransaction).toHaveBeenCalledWith('previous', 'user', {
      session,
      allowOpeningBalanceReset: true,
    });
    expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
    expect(Account.bulkWrite).not.toHaveBeenCalled();
    expect(Account.updateMany).toHaveBeenCalledWith({ site: 'site' }, { $set: { debit: 0, credit: 0 } }, { session });
    expect(Account.updateMany).toHaveBeenCalledWith(
      { site: 'site', _id: { $in: ['cash', 'operational'], $nin: ['operational'] }, amount: 0, debit: 0, credit: 0 },
      { $set: { isLocked: false } },
      { session }
    );
    expect(JournalTransactionDetail.distinct).toHaveBeenLastCalledWith('account', {
      site: 'site',
      account: { $in: ['cash', 'operational'] },
      _id: { $nin: ['old', 'reverse'] },
    });
    expect(draft.save).toHaveBeenCalledWith({ session });
    expect(draft.period).toBe(period);
    expect(draft.publishedDate).toBeInstanceOf(Date);
    expect(AccountDraftLog.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'UPDATE', balances: [] })], {
      session,
    });
    expect(session.commitTransaction).toHaveBeenCalled();
  }
);

test('nonzero revision still posts one balanced opening journal through the shared service', async () => {
  AccountDraft.findOne.mockReturnValue(query(published()));
  Account.find.mockReturnValue(
    query([
      { _id: 'cash', category: { isDebit: true } },
      { _id: 'equity', category: { isDebit: false } },
    ])
  );
  await service.commitCashAccount(
    {
      balances: [
        { account: 'cash', debit: 75 },
        { account: 'equity', credit: 75 },
      ],
      period,
    },
    'site',
    'user'
  );
  expect(journalService.createJournalTransaction).toHaveBeenCalledWith(
    expect.objectContaining({
      transactionType: 'OPENING_BALANCE',
      transactionDate: period,
      transactionDetail: [
        expect.objectContaining({ account: 'cash', debit: 75 }),
        expect.objectContaining({ account: 'equity', credit: 75 }),
      ],
    }),
    session,
    'user'
  );
  expect(session.commitTransaction).toHaveBeenCalled();
});

test('failed reversal aborts before clearing account snapshots or saving the draft', async () => {
  const draft = published();
  AccountDraft.findOne.mockReturnValue(query(draft));
  JournalTransaction.find.mockReturnValue(query([{ _id: 'previous' }]));
  journalService.voidJournalTransaction.mockRejectedValueOnce(new Error('reconciled'));
  await expect(service.commitCashAccount({ balances: [], period }, 'site')).rejects.toThrow('reconciled');
  expect(Account.updateMany).not.toHaveBeenCalled();
  expect(draft.save).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalled();
});

test('reset preserves the locked-period restriction', async () => {
  AccountDraft.findOne.mockReturnValue(query(published()));
  AccountingPeriod.findOne.mockReturnValue(query({ type: 'CLOSE', name: 'Closed' }));
  await expect(service.commitCashAccount({ balances: [], period }, 'site')).rejects.toThrow(/Tutup Buku/);
  expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
});

test('HTTP validation accepts an empty reset array while still requiring balances', () => {
  expect(commitValidation.body.validate({ period, balances: [] }).error).toBeUndefined();
  expect(commitValidation.body.validate({ period }).error).toBeDefined();
});

test('reset repairs a legacy snapshot whose opening journal was already manually voided', async () => {
  AccountDraft.findOne.mockReturnValue(query(published()));
  JournalTransaction.find.mockReturnValueOnce(query([])).mockReturnValueOnce(
    query([
      { _id: 'old', transactionDetail: ['old-detail'] },
      { _id: 'reverse', transactionDetail: ['reverse-detail'] },
    ])
  );
  JournalTransactionDetail.distinct.mockReturnValueOnce(query(['cash'])).mockReturnValueOnce(query([]));
  await service.commitCashAccount({ balances: [], period }, 'site', 'user');
  expect(journalService.voidJournalTransaction).not.toHaveBeenCalled();
  expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
  expect(Account.updateMany).toHaveBeenCalledWith({ site: 'site' }, { $set: { debit: 0, credit: 0 } }, { session });
  expect(Account.updateMany).toHaveBeenCalledWith(
    { site: 'site', _id: { $in: ['cash'], $nin: [] }, amount: 0, debit: 0, credit: 0 },
    { $set: { isLocked: false } },
    { session }
  );
  expect(session.commitTransaction).toHaveBeenCalled();
});

test('publishing the same imported replacement twice reverses each previous journal and never adds the old balances', async () => {
  AccountDraft.findOne.mockReturnValue(query(published()));
  Account.find.mockReturnValue(
    query([
      { _id: 'cash', category: { isDebit: true } },
      { _id: 'equity', category: { isDebit: false } },
    ])
  );
  JournalTransaction.find.mockImplementation((filter) => query(filter.status === 'ACTIVE' ? [{ _id: 'previous' }] : []));
  const data = {
    period,
    balances: [
      { account: 'cash', debit: 12.34, credit: 0 },
      { account: 'equity', debit: 0, credit: 0 },
    ],
  };
  await service.commitCashAccount(data, 'site', 'user');
  await service.commitCashAccount(data, 'site', 'user');
  expect(journalService.voidJournalTransaction).toHaveBeenCalledTimes(2);
  expect(journalService.createJournalTransaction).toHaveBeenCalledTimes(2);
  journalService.createJournalTransaction.mock.calls.forEach(([journal]) => {
    expect(journal.transactionDetail).toEqual([
      expect.objectContaining({ account: 'cash', debit: 12.34 }),
      expect.objectContaining({ account: 'equity', credit: 12.34 }),
    ]);
  });
});
