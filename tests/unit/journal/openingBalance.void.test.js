jest.mock('mongoose', () => ({}));
jest.mock('../../../src/modules/journal/journal.model', () => ({ JournalTransaction: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalDetail.service', () => ({}));
jest.mock('../../../src/modules/journal/journal.import.service', () => ({}));
jest.mock('../../../src/modules/medias', () => ({}));
jest.mock('../../../src/modules/account', () => ({ model: { Account: {} } }));
jest.mock('../../../src/modules/journal/journalAuditLog.service', () => ({ writeAuditLog: jest.fn() }));
jest.mock('../../../src/modules/journal/journalAuditLog.model', () => ({
  JournalAuditLog: { find: jest.fn(), findOne: jest.fn() },
}));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: { find: jest.fn() } }));
jest.mock('../../../src/modules/tag/tag.model', () => ({}));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: { find: jest.fn() } }));
jest.mock('../../../src/modules/asset/asset.model', () => ({}));
jest.mock('../../../src/modules/asset/asset.vendor', () => ({}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));

const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../../../src/modules/journal/journalDetail.model');
const { JournalAuditLog } = require('../../../src/modules/journal/journalAuditLog.model');
const { AccountingPeriod } = require('../../../src/modules/accountingPeriod/accountingPeriod.model');
const { PettyCashFund } = require('../../../src/modules/pettyCash/pettyCashFund.model');
const service = require('../../../src/modules/journal/journal.service');

const chain = (value) => ({
  session() {
    return this;
  },
  populate() {
    return this;
  },
  lean: async () => value,
  then: (resolve) => Promise.resolve(value).then(resolve),
});
let opening;
beforeEach(() => {
  jest.clearAllMocks();
  opening = {
    _id: 'opening',
    site: 'site',
    transactionType: 'OPENING_BALANCE',
    sourceType: null,
    status: 'ACTIVE',
    transactionNumber: 5,
    transactionDate: '2026-01-01',
    transactionDetail: ['detail'],
    save: jest.fn(),
  };
  JournalTransaction.findOne.mockReturnValue(chain(opening));
  JournalTransactionDetail.find.mockReturnValue(chain([]));
  JournalAuditLog.find.mockReturnValue(chain([]));
  JournalAuditLog.findOne.mockReturnValue(chain(null));
  AccountingPeriod.find.mockReturnValue(chain([]));
  PettyCashFund.find.mockReturnValue(chain([]));
});

test.each(['ACTIVE', 'REVERSAL'])('opening journal %s cannot be voided through the public service path', async (status) => {
  opening.status = status;
  await expect(service.voidJournalTransaction('opening', 'user')).rejects.toThrow(/halaman Saldo Awal/);
  expect(JournalTransactionDetail.find).not.toHaveBeenCalled();
  expect(opening.save).not.toHaveBeenCalled();
});

test('the general bypass for other modules does not bypass opening balance ownership', async () => {
  await expect(service.voidJournalTransaction('opening', 'user', { session: {}, bypassSourceBlock: true })).rejects.toThrow(
    /Saldo Awal/
  );
});

test('opening reset bypass requires the owning transaction session', async () => {
  await expect(service.voidJournalTransaction('opening', 'user', { allowOpeningBalanceReset: true })).rejects.toThrow(
    /Saldo Awal/
  );
});

test('account reset still reverses inside its transaction and preserves the opening source', async () => {
  const session = {};
  const reversal = { _id: 'reverse', save: jest.fn() };
  const create = jest.spyOn(service, 'createJournalTransaction').mockResolvedValue(reversal);
  await service.voidJournalTransaction('opening', 'user', { session, allowOpeningBalanceReset: true });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ sourceType: 'OPENING_BALANCE', transactionType: 'OPENING_BALANCE' }),
    session,
    'user',
    { allowHeadForReversal: true }
  );
  expect(reversal.status).toBe('REVERSAL');
  expect(reversal.reverses).toBe('opening');
  expect(opening.status).toBe('VOID');
  expect(opening.save).toHaveBeenCalledWith({ session });
});

test('list/detail voidability gives the same instruction while ordinary manual journals stay voidable', async () => {
  const base = { transactionDate: '2026-01-01', transactionDetail: [] };
  const result = await service.getVoidability(
    [
      { ...base, id: 'opening', transactionType: 'OPENING_BALANCE', status: 'ACTIVE' },
      { ...base, id: 'reverse', transactionType: 'OPENING_BALANCE', status: 'REVERSAL' },
      { ...base, id: 'manual', transactionType: 'DEFAULT', status: 'ACTIVE' },
    ],
    'site',
    'user'
  );
  expect(result.get('opening')).toEqual({ canVoid: false, voidBlockedReason: expect.stringMatching(/Saldo Awal/) });
  expect(result.get('reverse').canVoid).toBe(false);
  expect(result.get('manual').canVoid).toBe(true);
});

test('the journal list labels legacy opening reversals consistently with new ones', async () => {
  const [journal] = await service.attachJournalDetails([
    { id: 'reverse', status: 'REVERSAL', transactionType: 'OPENING_BALANCE', sourceType: null, transactionDetail: [] },
  ]);
  expect(journal.sourceType).toBe('OPENING_BALANCE');
  expect(journal.sourceLabel).toBe('Saldo Awal');
});
