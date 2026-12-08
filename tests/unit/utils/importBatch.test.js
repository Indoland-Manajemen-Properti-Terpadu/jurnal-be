jest.mock('../../../src/modules/dataImport/importBatch.model', () => ({
  ImportBatch: { createIndexes: jest.fn().mockResolvedValue(), create: jest.fn(), findOne: jest.fn() },
}));
const { ImportBatch } = require('../../../src/modules/dataImport/importBatch.model');
const service = require('../../../src/modules/dataImport/importBatch.service');

beforeEach(() => {
  ImportBatch.create.mockReset();
  ImportBatch.findOne.mockReset();
});

test('creates the unique index once before import writes', async () => {
  await Promise.all([service.ensureIndexes(), service.ensureIndexes()]);
  expect(ImportBatch.createIndexes).toHaveBeenCalledTimes(1);
});

test('looks up committed receipts in the site and import-kind scope', async () => {
  const query = { session: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue({ _id: 'receipt' }) };
  ImportBatch.findOne.mockReturnValue(query);
  await expect(service.assertAvailable('ACCOUNT', 'site-a', 'file-hash', 'session')).rejects.toMatchObject({
    statusCode: 409,
    data: { errorCode: 'IMPORT_ALREADY_COMPLETED' },
  });
  expect(ImportBatch.findOne).toHaveBeenCalledWith({ kind: 'ACCOUNT', site: 'site-a', fingerprint: 'file-hash' });
  expect(query.session).toHaveBeenCalledWith('session');
});

test('claims inside the posting transaction and maps concurrent duplicate-key failures to replay errors', async () => {
  const data = { kind: 'JOURNAL', site: 'site-a', fingerprint: 'file-hash' };
  await service.claim(data, 'session');
  expect(ImportBatch.create).toHaveBeenCalledWith([data], { session: 'session' });
  ImportBatch.create.mockRejectedValueOnce({ code: 11000 });
  await expect(service.claim(data, 'session')).rejects.toMatchObject({ statusCode: 409 });
  ImportBatch.create.mockRejectedValueOnce(new Error('Database failure'));
  await expect(service.claim(data, 'session')).rejects.toThrow('Database failure');
});
