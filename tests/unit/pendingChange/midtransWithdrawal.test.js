const mockSession = {
  startTransaction: jest.fn(),
  commitTransaction: jest.fn().mockResolvedValue(),
  abortTransaction: jest.fn().mockResolvedValue(),
  endSession: jest.fn().mockResolvedValue(),
};
jest.mock('mongoose', () => ({ startSession: jest.fn(async () => mockSession) }));
jest.mock('../../../src/modules/pendingChange/pendingChange.model', () => ({
  PendingChange: { create: jest.fn(), findOne: jest.fn(), findById: jest.fn(), find: jest.fn() },
}));
jest.mock('../../../src/modules/pendingChange/pendingChangeSetting.model', () => ({
  PendingChangeSetting: { findOne: jest.fn() },
}));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: {} }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: {} }));
jest.mock('../../../src/modules/saleReturn/saleReturn.logic', () => ({}));
jest.mock('../../../src/modules/journal/journal.service', () => ({ createJournalTransaction: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), error: jest.fn() }));

const mongoose = require('mongoose');
const { PendingChange } = require('../../../src/modules/pendingChange/pendingChange.model');
const { PendingChangeSetting } = require('../../../src/modules/pendingChange/pendingChangeSetting.model');
const journalService = require('../../../src/modules/journal/journal.service');
const settingService = require('../../../src/modules/setting/setting.service');
const service = require('../../../src/modules/pendingChange/pendingChange.service');
const { API_ACTOR } = require('../../../src/constant/actor');

const withdrawal = () => ({
  site: 'site-1',
  type: 'JOURNAL',
  referenceModel: 'JournalTransaction',
  referenceId: null,
  notes: 'Midtrans withdrawal WD-123',
  payload: {
    externalId: 'midtrans-withdrawal-123',
    referenceNumber: 'WD-123',
    transactionDate: '2026-12-10',
    transactionDetail: [
      { account: 'bank', debit: 990.12, credit: 0 },
      { account: 'midtrans', debit: 0, credit: 1000.125 },
      { account: 'expense', debit: 10.005, credit: 0 },
    ],
  },
});
const document = (data = withdrawal()) => {
  const doc = { ...data, _id: 'pending-1', status: 'PENDING', save: jest.fn().mockResolvedValue() };
  doc.set = jest.fn((key, value) => {
    doc[key] = value;
  });
  return doc;
};
let pending;

beforeEach(() => {
  jest.clearAllMocks();
  pending = document();
  PendingChange.create.mockImplementation(async (data) => {
    pending = document(data);
    return pending;
  });
  PendingChange.findOne.mockImplementation(async () => pending);
  PendingChange.findById.mockImplementation(async () => pending);
  PendingChangeSetting.findOne.mockResolvedValue({ autoApproveTypes: [] });
  settingService.getDecimalPrecision.mockResolvedValue(3);
  journalService.createJournalTransaction.mockResolvedValue({ _id: 'journal-123', transactionNumber: 'JV-123' });
});

test('stores gross withdrawal amount in both pending and journal notes using the site precision', async () => {
  const input = withdrawal();
  const result = await service.createPendingChange(input);
  expect(result.notes).toBe('Midtrans withdrawal WD-123 | Nominal withdrawal: Rp 1.000,125');
  expect(result.payload.notes).toBe(result.notes);
  expect(result.status).toBe('PENDING');
  expect(result.payload.referenceNumber).toBe('WD-123');
  expect(result.referenceNumber).toBeUndefined();
  expect(input.notes).toBe('Midtrans withdrawal WD-123');
  expect(input.payload.notes).toBeUndefined();
  expect(settingService.getDecimalPrecision).toHaveBeenCalledTimes(1);
  expect(settingService.getDecimalPrecision).toHaveBeenCalledWith('site-1');
  expect(journalService.createJournalTransaction).not.toHaveBeenCalled();
});

test.each([
  [0, 'Rp 1.000'],
  [2, 'Rp 1.000,13'],
  [4, 'Rp 1.000,1250'],
])('formats the amount at site precision %s', async (precision, formatted) => {
  settingService.getDecimalPrecision.mockResolvedValue(precision);
  const result = await service.createPendingChange(withdrawal());
  expect(result.notes).toBe(`Midtrans withdrawal WD-123 | Nominal withdrawal: ${formatted}`);
});

test('manual approval saves the actual journal ID to referenceId', async () => {
  const result = await service.approvePendingChange('pending-1', 'site-1');
  expect(PendingChange.findOne).toHaveBeenCalledWith({ _id: 'pending-1', site: 'site-1' });
  expect(journalService.createJournalTransaction).toHaveBeenCalledWith(
    { ...pending.payload, site: 'site-1' },
    null,
    API_ACTOR
  );
  expect(result.referenceId).toBe('journal-123');
  expect(result.payload.referenceNumber).toBe('WD-123');
  expect(result.status).toBe('APPROVED');
  expect(pending.set).toHaveBeenCalledWith('referenceId', 'journal-123');
  expect(pending.save).toHaveBeenCalledTimes(1);
  await expect(service.approvePendingChange('pending-1', 'site-1')).rejects.toThrow('already approved');
  expect(journalService.createJournalTransaction).toHaveBeenCalledTimes(1);
});

test('immediate auto-approval stores the journal ID and retains the amount in the notes', async () => {
  PendingChangeSetting.findOne.mockResolvedValue({ autoApproveTypes: ['JOURNAL'], executionType: 'IMMEDIATE' });
  const result = await service.createPendingChange(withdrawal());
  expect(result.referenceId).toBe('journal-123');
  expect(result.status).toBe('APPROVED');
  expect(result.isAutoApproved).toBe(true);
  expect(result.notes).toContain('Rp 1.000,125');
  expect(result.payload.notes).toBe(result.notes);
});

test('bulk approval uses the same journal reference handling', async () => {
  PendingChange.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([pending]) });
  const result = await service.approveAllPendingChanges('JOURNAL', 'site-1');
  expect(result).toMatchObject({ successCount: 1, failedCount: 0 });
  expect(pending.referenceId).toBe('journal-123');
});

test('does not add a reference or approve when journal creation fails', async () => {
  journalService.createJournalTransaction.mockRejectedValueOnce(new Error('Journal rejected'));
  await expect(service.approvePendingChange('pending-1', 'site-1')).rejects.toThrow('Journal rejected');
  expect(pending.referenceNumber).toBeUndefined();
  expect(pending.referenceId).toBeNull();
  expect(pending.status).toBe('PENDING');
  expect(pending.save).not.toHaveBeenCalled();
});

test('other external journal notes and reference fields retain their existing behavior', async () => {
  const input = withdrawal();
  input.payload.externalId = 'deposit-topup-123';
  await service.createPendingChange(input);
  expect(pending.notes).toBe(input.notes);
  expect(settingService.getDecimalPrecision).not.toHaveBeenCalled();
  const result = await service.approvePendingChange('pending-1', 'site-1');
  expect(result.referenceId).toBe('journal-123');
  expect(result.referenceNumber).toBeUndefined();
  expect(result.payload.referenceNumber).toBe('WD-123');
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(journalService.createJournalTransaction).toHaveBeenCalledWith(
    { ...input.payload, site: 'site-1' },
    null,
    API_ACTOR
  );
});
