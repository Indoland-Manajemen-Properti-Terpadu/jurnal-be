jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'pro201-unit-test' } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/product/product.model', () => ({ Product: { find: jest.fn() } }));
jest.mock('../../../src/modules/unit/unit.model', () => ({ Unit: { find: jest.fn() } }));
jest.mock('../../../src/modules/warehouse/warehouse.model', () => ({ Warehouse: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchaseRequest/purchaseRequest.model', () => ({ PurchaseRequest: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchase/purchaseNumber', () => ({
  PurchaseSequence: { updateOne: jest.fn(), findOneAndUpdate: jest.fn() },
}));
jest.mock('../../../src/modules/purchaseRequest/purchaseRequest.service', () => ({ createPurchaseRequest: jest.fn() }));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  assertAvailable: jest.fn(),
  ensureIndexes: jest.fn(),
  claim: jest.fn(),
}));

const mongoose = require('mongoose');
const { readFile, removeFile } = require('../../../src/utils/multer');
const { Product } = require('../../../src/modules/product/product.model');
const { Unit } = require('../../../src/modules/unit/unit.model');
const { Warehouse } = require('../../../src/modules/warehouse/warehouse.model');
const { PurchaseRequest } = require('../../../src/modules/purchaseRequest/purchaseRequest.model');
const { PurchaseSequence } = require('../../../src/modules/purchase/purchaseNumber');
const { createPurchaseRequest } = require('../../../src/modules/purchaseRequest/purchaseRequest.service');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const service = require('../../../src/modules/purchaseRequest/purchaseRequest.import.service');

const file = { path: '/uploads/test.csv', originalname: 'test.csv' };
const actor = { id: 'actor-a' };
const csv =
  'Keperluan,Tanggal Permintaan,Dibutuhkan Pada,Barang / Jasa,Spesifikasi,Qty\nA,2020-01-01,2020-01-02,Lampu,12W,2\nA,2020-01-01,2020-01-02,Lampu,20W,1\nB,2020-01-01,2020-01-02,Lampu,,3\n';
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
let session;
beforeEach(() => {
  jest.resetAllMocks();
  readFile.mockReturnValue(Buffer.from(csv));
  Product.find.mockReturnValue(query([{ _id: 'product', name: 'Lampu', sku: 'L1', unit: 'unit' }]));
  Unit.find.mockReturnValue(query([{ _id: 'unit', name: 'pcs' }]));
  Warehouse.find.mockReturnValue(query([{ _id: 'warehouse', name: 'Utama', code: 'G1', isDefault: true }]));
  PurchaseRequest.find.mockReturnValue(query([]));
  session = { withTransaction: jest.fn(async (work) => work()), endSession: jest.fn() };
  mongoose.startSession.mockResolvedValue(session);
  let seq = 0;
  createPurchaseRequest.mockImplementation(async (payload) => {
    seq += 1;
    return { id: `draft-${seq}`, transactionNumber: `FPPBJ/000${seq}`, status: 'DRAFT', ...payload };
  });
});

test('preview writes nothing; commit sends two drafts and receipt through the same transaction', async () => {
  const preview = await service.previewImport(file, 'site-a', actor);
  expect(preview).toMatchObject({ canImport: true, totalRows: 3, totalRequests: 2, invalidRows: 0 });
  expect(createPurchaseRequest).not.toHaveBeenCalled();
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  const result = await service.commitImport(file, 'site-a', actor, preview.previewToken);
  expect(result).toMatchObject({
    imported: 2,
    importedLines: 3,
    failed: 0,
    requests: [
      { status: 'DRAFT', transactionNumber: 'FPPBJ/0001' },
      { status: 'DRAFT', transactionNumber: 'FPPBJ/0002' },
    ],
  });
  expect(createPurchaseRequest).toHaveBeenCalledTimes(2);
  expect(createPurchaseRequest).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'A' }), 'site-a', actor, {
    session,
  });
  expect(receipts.claim).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'PURCHASE_REQUEST', imported: 2, importedLines: 3 }),
    session
  );
  expect(session.withTransaction).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalledTimes(1);
  expect(removeFile).toHaveBeenCalledTimes(2);
  expect(Product.find).toHaveBeenCalledWith(expect.objectContaining({ site: 'site-a' }));
  expect(Product.find.mock.results[1].value.session).toHaveBeenCalledWith(session);
  expect(PurchaseSequence.findOneAndUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ _id: 'site-a:purchaseRequestImport' }),
    expect.anything(),
    expect.objectContaining({ session })
  );
});

test('one invalid row blocks the whole file and issues no approval', async () => {
  readFile.mockReturnValue(Buffer.from(csv.replace('12W,2', '12W,0')));
  const preview = await service.previewImport(file, 'site-a', actor);
  expect(preview).toMatchObject({ canImport: false, invalidRows: 1, previewToken: null });
  await expect(service.commitImport(file, 'site-a', actor, preview.previewToken)).rejects.toMatchObject({ statusCode: 400 });
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(createPurchaseRequest).not.toHaveBeenCalled();
});

test.each(['file', 'actor', 'site'])('commit rejects changed %s before starting a transaction', async (changed) => {
  const preview = await service.previewImport(file, 'site-a', actor);
  if (changed === 'file') readFile.mockReturnValue(Buffer.from(csv.replace('12W', '15W')));
  await expect(
    service.commitImport(
      file,
      changed === 'site' ? 'site-b' : 'site-a',
      changed === 'actor' ? { id: 'actor-b' } : actor,
      preview.previewToken
    )
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(createPurchaseRequest).not.toHaveBeenCalled();
});

test('deleted references or changed defaults since preview require a fresh preview', async () => {
  const preview = await service.previewImport(file, 'site-a', actor);
  Product.find.mockReturnValue(query([]));
  await expect(service.commitImport(file, 'site-a', actor, preview.previewToken)).rejects.toMatchObject({
    statusCode: 400,
    data: { details: expect.arrayContaining([expect.objectContaining({ row: 2, field: 'product' })]) },
  });
  expect(createPurchaseRequest).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test('changed default warehouse invalidates the resolved-data approval even if all rows remain valid', async () => {
  const preview = await service.previewImport(file, 'site-a', actor);
  Warehouse.find.mockReturnValue(query([{ _id: 'warehouse-b', name: 'Baru', code: 'G2', isDefault: true }]));
  await expect(service.commitImport(file, 'site-a', actor, preview.previewToken)).rejects.toMatchObject({ statusCode: 400 });
  expect(createPurchaseRequest).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
});

test('re-upload and a concurrent completed import stop before creating drafts', async () => {
  const preview = await service.previewImport(file, 'site-a', actor);
  receipts.assertAvailable.mockRejectedValue(Object.assign(new Error('Sudah diimpor'), { statusCode: 409 }));
  await expect(service.previewImport(file, 'site-a', actor)).rejects.toMatchObject({ statusCode: 409 });
  await expect(service.commitImport(file, 'site-a', actor, preview.previewToken)).rejects.toMatchObject({ statusCode: 409 });
  expect(createPurchaseRequest).not.toHaveBeenCalled();
});

test('a later create failure escapes the transaction callback and cannot return partial success', async () => {
  const preview = await service.previewImport(file, 'site-a', actor);
  createPurchaseRequest
    .mockResolvedValueOnce({ id: 'first', transactionNumber: 'FPPBJ/0001', status: 'DRAFT' })
    .mockRejectedValueOnce(new Error('DB write failed'));
  await expect(service.commitImport(file, 'site-a', actor, preview.previewToken)).rejects.toThrow('DB write failed');
  expect(session.withTransaction).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalledTimes(1);
  expect(removeFile).toHaveBeenCalledTimes(2);
});

test('legacy xls is refused and uploaded file is removed', async () => {
  await expect(service.previewImport({ ...file, originalname: 'old.xls' }, 'site-a', actor)).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(removeFile).toHaveBeenCalledWith(file.path);
});
