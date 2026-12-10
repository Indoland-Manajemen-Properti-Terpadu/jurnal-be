jest.mock('mongoose', () => ({}));
jest.mock('../../../src/modules/journal/journal.model', () => ({
  JournalTransaction: { findOne: jest.fn() },
  JournalTransactionSequence: {},
}));
jest.mock('../../../src/modules/journal/journalDetail.service', () => ({}));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: {} }));
jest.mock('../../../src/modules/journal/journal.import.service', () => ({}));
jest.mock('../../../src/modules/journal/journalAuditLog.service', () => ({}));
jest.mock('../../../src/modules/journal/journalAuditLog.model', () => ({ JournalAuditLog: {} }));
jest.mock('../../../src/modules/medias', () => ({ service: {} }));
jest.mock('../../../src/modules/account', () => ({ model: { Account: { find: jest.fn() } }, service: {} }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({ assertPostableAccounts: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: {} }));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: {} }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: {} }));
jest.mock('../../../src/modules/asset/asset.model', () => ({ Asset: {} }));
jest.mock('../../../src/modules/asset/asset.vendor', () => ({}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/pendingChange/pendingChange.model', () => ({ PendingChange: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/pendingChange/pendingChange.service', () => ({ createPendingChange: jest.fn() }));

const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const {
  model: { Account },
} = require('../../../src/modules/account');
const { PendingChange } = require('../../../src/modules/pendingChange/pendingChange.model');
const pendingService = require('../../../src/modules/pendingChange/pendingChange.service');
const service = require('../../../src/modules/journal/journal.service');

const payload = () => ({
  site: 'site-1',
  externalId: 'midtrans-withdrawal-123',
  referenceNumber: 'WD-123',
  notes: 'Midtrans withdrawal WD-123',
  transactionDate: '2026-12-10',
  transactionDetail: [
    { account: 'bank', debit: 1000, credit: 0 },
    { account: 'midtrans', debit: 0, credit: 1000 },
  ],
});
const journalLookup = (result) => ({
  collation: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(result),
});

beforeEach(() => {
  jest.clearAllMocks();
  Account.find.mockResolvedValue([{ _id: 'bank' }, { _id: 'midtrans' }]);
  PendingChange.findOne.mockResolvedValue(null);
  JournalTransaction.findOne.mockReturnValue(journalLookup(null));
  pendingService.createPendingChange.mockImplementation(async (data) => ({ ...data, _id: 'pending-1', status: 'PENDING' }));
});

test('copies the withdrawal order ID to payload.referenceNumber before approval', async () => {
  const data = payload();
  const result = await service.createExternalJournalTransaction(data);
  expect(result.payload.referenceNumber).toBe('WD-123');
  expect(result.referenceId).toBeNull();
  expect(pendingService.createPendingChange).toHaveBeenCalledWith(
    expect.objectContaining({
      site: 'site-1',
      type: 'JOURNAL',
      referenceModel: 'JournalTransaction',
      payload: expect.objectContaining({ externalId: 'midtrans-withdrawal-123', referenceNumber: 'WD-123' }),
    })
  );
  expect(JournalTransaction.findOne).toHaveBeenCalledWith(
    { site: 'site-1', referenceNumber: 'WD-123', deleted: false },
    { _id: 1 },
    { autopopulate: false }
  );
});

test.each(['PENDING', 'APPROVED'])('retry returns the same %s change even when its order ID is in use', async (status) => {
  const existing = {
    _id: 'pending-1',
    site: 'site-1',
    status,
    referenceId: status === 'APPROVED' ? 'journal-1' : null,
    payload: payload(),
  };
  PendingChange.findOne.mockResolvedValue(existing);
  JournalTransaction.findOne.mockReturnValue(journalLookup({ _id: 'journal-1' }));
  const result = await service.createExternalJournalTransaction(payload());
  expect(result).toBe(existing);
  expect(PendingChange.findOne).toHaveBeenCalledWith({
    site: 'site-1',
    type: 'JOURNAL',
    'payload.externalId': 'midtrans-withdrawal-123',
  });
  expect(JournalTransaction.findOne).not.toHaveBeenCalled();
  expect(pendingService.createPendingChange).not.toHaveBeenCalled();
});

test('a different withdrawal cannot reuse a journal reference number within the same site', async () => {
  JournalTransaction.findOne.mockReturnValue(journalLookup({ _id: 'another-journal' }));
  await expect(service.createExternalJournalTransaction(payload())).rejects.toThrow('Nomor transaksi sudah digunakan');
  expect(pendingService.createPendingChange).not.toHaveBeenCalled();
});

test('duplicate lookup remains scoped to the requested site', async () => {
  const data = { ...payload(), site: 'site-2' };
  const result = await service.createExternalJournalTransaction(data);
  expect(result.site).toBe('site-2');
  expect(PendingChange.findOne).toHaveBeenCalledWith({
    site: 'site-2',
    type: 'JOURNAL',
    'payload.externalId': 'midtrans-withdrawal-123',
  });
  expect(JournalTransaction.findOne).toHaveBeenCalledWith(
    { site: 'site-2', referenceNumber: 'WD-123', deleted: false },
    { _id: 1 },
    { autopopulate: false }
  );
});
