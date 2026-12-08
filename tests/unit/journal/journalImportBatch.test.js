jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journal.model', () => ({ JournalTransaction: { find: jest.fn() } }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({ AccountingPeriod: { find: jest.fn() } }));
jest.mock('../../../src/modules/journal/journalAuditLog.service', () => ({ writeAuditLog: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'unit-test-preview-secret' } }));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  ensureIndexes: jest.fn(),
  assertAvailable: jest.fn(),
  claim: jest.fn(),
}));
jest.mock('../../../src/modules/pettyCash/pettyCashFund.model', () => ({ PettyCashFund: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));

const mongoose = require('mongoose');
const XLSX = require('xlsx');
const { readFile, removeFile } = require('../../../src/utils/multer');
const { Account } = require('../../../src/modules/account/account.model');
const { AccountingPeriod } = require('../../../src/modules/accountingPeriod/accountingPeriod.model');
const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const audit = require('../../../src/modules/journal/journalAuditLog.service');
const {
  importJournalTransaction,
  previewJournalImport,
  getTemplateBuffer,
} = require('../../../src/modules/journal/journal.import.service');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const { PettyCashFund } = require('../../../src/modules/pettyCash/pettyCashFund.model');
const { COLUMNS, readImportRows, validateImportRows } = require('../../../src/modules/journal/journal.import');
const ApiError = require('../../../src/utils/ApiError');

const file = { path: '/uploads/test.csv', originalname: 'test.csv' };
const accounts = [
  { _id: 'cash', accountNumber: '001', name: 'Kas', subAccount: [] },
  { _id: 'capital', accountNumber: '002', name: 'Modal', subAccount: [] },
];
const lines = [
  [17001, '01/12/2026', '001', 'Kas', '1000.125', '0', 'Modal'],
  [17001, '01/12/2026', '002', 'Modal', '0', '1000.125', ''],
  [17002, '02/12/2026', '001', 'Kas', '0.3', '0', ''],
  [17002, '02/12/2026', '002', 'Modal', '0', '0.3', ''],
];
const query = (value) => ({
  session: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const csv = (rows) =>
  Buffer.from([COLUMNS.map((column) => column.key).join(','), ...rows.map((row) => row.join(','))].join('\n'));
let session;
let createJournal;

beforeEach(() => {
  jest.clearAllMocks();
  receipts.assertAvailable.mockReset();
  receipts.claim.mockReset();
  let active = false;
  session = {
    startTransaction: jest.fn(() => {
      active = true;
    }),
    commitTransaction: jest.fn(async () => {
      active = false;
    }),
    abortTransaction: jest.fn(async () => {
      active = false;
    }),
    inTransaction: jest.fn(() => active),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  readFile.mockReturnValue(csv(lines));
  Account.find.mockReturnValue(query(accounts));
  JournalTransaction.find.mockReturnValue(query([]));
  AccountingPeriod.find.mockReturnValue(query([]));
  PettyCashFund.find.mockReturnValue(query([]));
  let nextNumber = 32000;
  createJournal = jest.fn(async (data) => {
    nextNumber += 1;
    return { ...data, _id: `id-${nextNumber}`, transactionNumber: nextNumber };
  });
});

test('previews every row without posting; one invalid line invalidates the complete journal', async () => {
  Account.find.mockReturnValue(query(accounts.slice(0, 1)));
  const preview = await previewJournalImport(file, 'site-a', 'actor', 3);
  expect(preview).toMatchObject({
    totalRows: 4,
    validRows: 0,
    invalidRows: 4,
    validTransactions: 0,
    invalidTransactions: 2,
    previewToken: null,
    canImport: false,
    precision: 3,
  });
  expect(preview.rows.every((row) => row.errors.length > 0)).toBe(true);
  expect(createJournal).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledWith(file.path);
});

test('returns counts for mixed valid and invalid journals, including all input errors', async () => {
  const rows = lines.map((line) => [...line]);
  rows[0][4] = 'not money';
  readFile.mockReturnValue(csv(rows));
  const preview = await previewJournalImport(file, 'site-a', 'actor', 3);
  expect(preview).toMatchObject({
    totalRows: 4,
    validRows: 2,
    invalidRows: 2,
    validTransactions: 1,
    invalidTransactions: 1,
    canImport: false,
  });
  expect(preview.rows[0].debit).toBeNull();
  expect(preview.rows[1].errors).not.toHaveLength(0);
});

test('commit rechecks database changes after a successful preview', async () => {
  const preview = await previewJournalImport(file, 'site-a', 'actor', 3);
  expect(preview.canImport).toBe(true);
  expect(preview.previewToken).toEqual(expect.any(String));
  AccountingPeriod.find.mockReturnValue(query([{ startDate: '2026-12-01', endDate: '2026-12-31' }]));
  await expect(
    importJournalTransaction(file, 'site-a', 'actor', createJournal, { previewToken: preview.previewToken })
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(createJournal).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
});

test('binds preview approval to the original file, site and actor', async () => {
  const preview = await previewJournalImport(file, 'site-a', 'actor', 3);
  await expect(
    importJournalTransaction(file, 'site-b', 'actor', createJournal, { previewToken: preview.previewToken })
  ).rejects.toThrow('Pratinjau tidak valid');
  await expect(
    importJournalTransaction(file, 'site-a', 'different-user', createJournal, { previewToken: preview.previewToken })
  ).rejects.toThrow('Pratinjau tidak valid');
  readFile.mockReturnValue(csv(lines.slice(0, 2)));
  await expect(
    importJournalTransaction(file, 'site-a', 'actor', createJournal, { previewToken: preview.previewToken })
  ).rejects.toThrow('Pratinjau tidak valid');
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('claims the file in the posting transaction and preserves creator/time metadata', async () => {
  const preview = await previewJournalImport(file, 'site-a', 'actor', 2);
  expect(preview.rows[0].debit).toBe(1000.13);
  await importJournalTransaction(file, 'site-a', 'actor', createJournal, {
    previewToken: preview.previewToken,
    performedByName: 'Aldi',
  });
  expect(receipts.claim).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'JOURNAL',
      site: 'site-a',
      performedBy: 'actor',
      imported: 2,
      fingerprint: expect.any(String),
    }),
    session
  );
  expect(createJournal.mock.calls[0][0]).toMatchObject({
    importInfo: { performedBy: 'actor', performedByName: 'Aldi', importedAt: expect.any(Date) },
    transactionDetail: [{ debit: 1000.125 }, { credit: 1000.125 }],
  });
});

test('a duplicate receipt blocks replay without creating journals', async () => {
  receipts.claim.mockRejectedValue(new ApiError(409, 'File ini sudah berhasil diimport'));
  await expect(importJournalTransaction(file, 'site-a', 'actor', createJournal)).rejects.toMatchObject({ statusCode: 409 });
  expect(createJournal).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
});

test('posts the complete batch with preserved decimals, session and actor, and audits only after commit', async () => {
  let nextNumber = 32000;
  createJournal.mockImplementation(async (data) => {
    expect(audit.writeAuditLog).not.toHaveBeenCalled();
    nextNumber += 1;
    return { ...data, _id: `id-${nextNumber}`, transactionNumber: nextNumber };
  });
  const result = await importJournalTransaction(file, 'site-a', 'actor', createJournal);
  expect(result).toEqual({
    imported: 2,
    importedLines: 4,
    journals: [
      { journalCode: '17001', id: 'id-32001', transactionNumber: 32001 },
      { journalCode: '17002', id: 'id-32002', transactionNumber: 32002 },
    ],
  });
  expect(createJournal).toHaveBeenCalledTimes(2);
  expect(createJournal.mock.calls[0][0]).toMatchObject({
    site: 'site-a',
    transactionDetail: [
      { account: 'cash', debit: 1000.125 },
      { account: 'capital', credit: 1000.125 },
    ],
  });
  expect(createJournal.mock.calls[0].slice(1)).toEqual([session, 'actor', { skipAuditLog: true }]);
  expect(assertPostableAccounts).toHaveBeenCalledWith(['cash', 'capital'], { session, force: true });
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  expect(session.abortTransaction).not.toHaveBeenCalled();
  expect(audit.writeAuditLog).toHaveBeenCalledTimes(2);
  expect(audit.writeAuditLog.mock.calls[0][0]).toMatchObject({ action: 'IMPORT', site: 'site-a', performedBy: 'actor' });
  expect(Account.find.mock.calls[0][0]).toMatchObject({ site: 'site-a', deleted: false });
  expect(createJournal.mock.calls.every(([data]) => !('transactionNumber' in data) && !('journalCode' in data))).toBe(true);
  expect(JournalTransaction.find).not.toHaveBeenCalled();
  expect(audit.writeAuditLog.mock.calls[0][0].snapshot.transactionNumber).toBe(32001);
  expect(session.endSession).toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledWith(file.path);
});

test('rolls back all writes when a later journal fails and produces no audit entries', async () => {
  createJournal
    .mockResolvedValueOnce({ _id: 'first', transactionNumber: 17001 })
    .mockRejectedValueOnce(new ApiError(400, 'Akun kas kecil tidak boleh dipakai'));
  await expect(importJournalTransaction(file, 'site-a', 'actor', createJournal)).rejects.toMatchObject({
    data: {
      details: expect.arrayContaining([expect.objectContaining({ row: 4, message: 'Akun kas kecil tidak boleh dipakai' })]),
    },
  });
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  expect(session.commitTransaction).not.toHaveBeenCalled();
  expect(audit.writeAuditLog).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalled();
});

test.each(['missing', 'head', 'archived', 'locked'])('rejects %s before posting anything', async (reason) => {
  if (reason === 'missing') Account.find.mockReturnValue(query(accounts.slice(0, 1)));
  if (reason === 'head') Account.find.mockReturnValue(query([{ ...accounts[0], subAccount: ['child'] }, accounts[1]]));
  if (reason === 'archived') Account.find.mockReturnValue(query([{ ...accounts[0], isArchived: true }, accounts[1]]));
  if (reason === 'locked')
    AccountingPeriod.find.mockReturnValue(query([{ startDate: '2026-12-02', endDate: '2026-12-31' }]));
  await expect(importJournalTransaction(file, 'site-a', 'actor', createJournal)).rejects.toMatchObject({
    statusCode: 400,
    data: { errorCode: 'JOURNAL_IMPORT_INVALID', details: expect.any(Array) },
  });
  expect(createJournal).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalled();
});

test('rejects malformed input without opening a transaction and cleans the upload', async () => {
  readFile.mockReturnValue(csv([lines[0]]));
  await expect(importJournalTransaction(file, 'site-a', 'actor', createJournal)).rejects.toThrow('Import dibatalkan');
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(removeFile).toHaveBeenCalledWith(file.path);
  await expect(importJournalTransaction(undefined, 'site-a', 'actor', createJournal)).rejects.toThrow('Pilih file');
});

test('the actual downloaded Excel template can be populated and imported through the batch service', async () => {
  const bytes = await getTemplateBuffer('site-a', 4);
  expect(Account.find.mock.calls[0][0]).toMatchObject({
    site: 'site-a',
    isArchived: { $ne: true },
    'subAccount.0': { $exists: false },
  });
  const workbook = XLSX.read(bytes, { type: 'buffer' });
  XLSX.utils.sheet_add_aoa(workbook.Sheets['Journal Template'], lines.slice(0, 2), { origin: 'A6' });
  const filled = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  expect(validateImportRows(readImportRows(filled, 'filled.xlsx'))[0][0].debit).toBe(1000.125);
  readFile.mockReturnValue(filled);
  const result = await importJournalTransaction({ ...file, originalname: 'filled.xlsx' }, 'site-a', 'actor', createJournal);
  expect(result).toEqual({
    imported: 1,
    importedLines: 2,
    journals: [{ journalCode: '17001', id: 'id-32001', transactionNumber: 32001 }],
  });
});

test('reuses J1 in a different file and month while system numbers continue independently', async () => {
  const first = lines.slice(0, 2).map((line) => line.map((value, index) => (index === 0 ? 'J1' : value)));
  readFile.mockReturnValue(csv(first));
  JournalTransaction.find.mockReturnValue(query([{ transactionNumber: 1 }]));
  const preview = await previewJournalImport(file, 'site-a', 'actor', 3);
  expect(preview.canImport).toBe(true);
  expect(preview.rows[0]).toMatchObject({ journalCode: 'J1', transactionNumber: null });
  expect(createJournal).not.toHaveBeenCalled();
  const result = await importJournalTransaction(file, 'site-a', 'actor', createJournal, {
    previewToken: preview.previewToken,
  });
  expect(result.journals[0]).toMatchObject({ journalCode: 'J1', transactionNumber: 32001 });

  const nextMonth = first.map((line) => line.map((value, index) => (index === 1 ? '01/01/2027' : value)));
  readFile.mockReturnValue(csv(nextMonth));
  const nextPreview = await previewJournalImport(file, 'site-a', 'actor', 3);
  const nextResult = await importJournalTransaction(file, 'site-a', 'actor', createJournal, {
    previewToken: nextPreview.previewToken,
  });
  expect(nextResult.journals[0]).toMatchObject({ journalCode: 'J1', transactionNumber: 32002 });
  expect(JournalTransaction.find).not.toHaveBeenCalled();
  expect(receipts.claim.mock.calls[0][0].fingerprint).not.toBe(receipts.claim.mock.calls[1][0].fingerprint);
});
