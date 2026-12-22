jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'settings-import-unit-test' } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/paymentTerm/paymentTerm.model', () => ({ PaymentTerm: { find: jest.fn() } }));
jest.mock('../../../src/modules/paymentMethod/paymentMethod.model', () => ({ PaymentMethod: { find: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ NumberFormat: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/paymentTerm/paymentTerm.service', () => ({ createPaymentTerm: jest.fn() }));
jest.mock('../../../src/modules/paymentMethod/paymentMethod.service', () => ({ createPaymentMethod: jest.fn() }));
jest.mock('../../../src/modules/tax/tax.service', () => ({ createTax: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({
  createNumberFormat: jest.fn(),
  getDecimalPrecision: jest.fn(),
}));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  assertAvailable: jest.fn(),
  ensureIndexes: jest.fn(),
  claim: jest.fn(),
}));
jest.mock('../../../src/modules/settingsImport/settingsImport.lock', () => ({ acquire: jest.fn() }));

const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { PaymentTerm } = require('../../../src/modules/paymentTerm/paymentTerm.model');
const { PaymentMethod } = require('../../../src/modules/paymentMethod/paymentMethod.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const { NumberFormat } = require('../../../src/modules/setting/setting.model');
const { Account } = require('../../../src/modules/account/account.model');
const { createPaymentTerm } = require('../../../src/modules/paymentTerm/paymentTerm.service');
const { createPaymentMethod } = require('../../../src/modules/paymentMethod/paymentMethod.service');
const { createTax } = require('../../../src/modules/tax/tax.service');
const { createNumberFormat, getDecimalPrecision } = require('../../../src/modules/setting/setting.service');
const { readFile, removeFile } = require('../../../src/utils/multer');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const lock = require('../../../src/modules/settingsImport/settingsImport.lock');
const service = require('../../../src/modules/settingsImport/settingsImport.service');

const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const file = { path: '/uploads/unit.csv', originalname: 'unit.csv' };
const creators = {
  PAYMENT_TERM: createPaymentTerm,
  PAYMENT_METHOD: createPaymentMethod,
  TAX: createTax,
  NUMBER_FORMAT: createNumberFormat,
};
const fixtures = {
  PAYMENT_TERM: 'Nama Termin,Berlaku Untuk,Cara Penagihan\nBayar akhir,Barang (PO),Sekali tagih',
  PAYMENT_METHOD: 'Nama Metode Pembayaran,Biaya Admin\nTunai,0',
  TAX: 'Nama Pajak,Tarif,Dampak ke Tagihan\nPajak uji,2,Memotong tagihan',
  NUMBER_FORMAT: 'Jenis Dokumen,Prefix,Suffix,Nomor Awal,Aktif\nFaktur penjualan,INV/,/26,150,Ya',
};
let session;
beforeEach(() => {
  jest.resetAllMocks();
  [PaymentTerm, PaymentMethod, Tax, NumberFormat, Account].forEach((Model) => Model.find.mockReturnValue(query([])));
  getDecimalPrecision.mockResolvedValue(3);
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
});

test.each(Object.keys(fixtures))(
  '%s previews without writes then commits through its normal service in one session',
  async (kind) => {
    readFile.mockReturnValue(Buffer.from(fixtures[kind]));
    const preview = await service.previewImport(kind, file, 'site', 'actor');
    expect(preview).toMatchObject({ canImport: true, totalRows: 1, precision: 3 });
    expect(preview.previewToken).toEqual(expect.any(String));
    expect(creators[kind]).not.toHaveBeenCalled();
    expect(mongoose.startSession).not.toHaveBeenCalled();
    expect(preview.rows[0].payload).toBeUndefined();
    await expect(service.commitImport(kind, file, 'site', 'actor', preview.previewToken)).resolves.toEqual({
      imported: 1,
      importedLines: 1,
      failed: 0,
    });
    expect(lock.acquire).toHaveBeenCalledWith(kind, 'site', session);
    expect(creators[kind]).toHaveBeenCalledWith(
      expect.objectContaining({ site: 'site' }),
      ...(kind === 'PAYMENT_TERM' ? ['actor', session] : [session])
    );
    expect(receipts.claim).toHaveBeenCalledWith(
      expect.objectContaining({ kind, site: 'site', performedBy: 'actor', imported: 1 }),
      session
    );
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
    expect(session.abortTransaction).not.toHaveBeenCalled();
    expect(removeFile).toHaveBeenCalledTimes(2);
  }
);

test('mixed rows return line errors and no approval; a failed second create aborts the whole transaction', async () => {
  readFile.mockReturnValue(Buffer.from('Nama Metode Pembayaran,Biaya Admin\nTunai,0\nKartu,-1'));
  const invalid = await service.previewImport('PAYMENT_METHOD', file, 'site', 'actor');
  expect(invalid).toMatchObject({ totalRows: 2, validRows: 1, invalidRows: 1, canImport: false, previewToken: null });
  expect(invalid.rows[1]).toMatchObject({ rowNumber: 3, errors: [expect.objectContaining({ field: 'fee' })] });
  expect(createPaymentMethod).not.toHaveBeenCalled();
  readFile.mockReturnValue(Buffer.from('Nama Metode Pembayaran\nTunai\nKartu'));
  const valid = await service.previewImport('PAYMENT_METHOD', file, 'site', 'actor');
  createPaymentMethod.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('row 2 failed'));
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', valid.previewToken)).rejects.toThrow(
    'row 2 failed'
  );
  expect(createPaymentMethod).toHaveBeenCalledTimes(2);
  expect(session.commitTransaction).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test('commit rejects a changed file, actor/site or missing approval before starting a transaction', async () => {
  readFile.mockReturnValue(Buffer.from(fixtures.PAYMENT_METHOD));
  const preview = await service.previewImport('PAYMENT_METHOD', file, 'site', 'actor');
  await expect(service.commitImport('PAYMENT_METHOD', file, 'other', 'actor', preview.previewToken)).rejects.toThrow(
    /Pratinjau/
  );
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'other', preview.previewToken)).rejects.toThrow(
    /Pratinjau/
  );
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', '')).rejects.toThrow(/Pratinjau/);
  readFile.mockReturnValue(Buffer.from('Nama Metode Pembayaran\nBaru'));
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', preview.previewToken)).rejects.toThrow(
    /Pratinjau/
  );
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('commit reloads references and duplicates; changed resolved account data invalidates approval', async () => {
  const account = { _id: 'account1', accountNumber: '1-10001', name: 'Bank', category: { categoryID: 'KB' } };
  Account.find.mockReturnValue(query([account]));
  readFile.mockReturnValue(Buffer.from('Nama Metode Pembayaran,Akun Kas & Bank Default\nTransfer,1-10001'));
  const preview = await service.previewImport('PAYMENT_METHOD', file, 'site', 'actor');
  Account.find.mockReturnValue(query([{ ...account, _id: 'account2' }]));
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', preview.previewToken)).rejects.toThrow(
    /Pratinjau/
  );
  expect(createPaymentMethod).not.toHaveBeenCalled();
  Account.find.mockReturnValue(query([account]));
  PaymentMethod.find.mockReturnValue(query([{ name: 'TRANSFER' }]));
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', preview.previewToken)).rejects.toThrow(
    /Data berubah/
  );
});

test('completed file and concurrent import conflicts are reported without another create', async () => {
  readFile.mockReturnValue(Buffer.from(fixtures.PAYMENT_METHOD));
  const preview = await service.previewImport('PAYMENT_METHOD', file, 'site', 'actor');
  receipts.assertAvailable.mockRejectedValueOnce(new Error('File sudah berhasil'));
  await expect(service.previewImport('PAYMENT_METHOD', file, 'site', 'actor')).rejects.toThrow(/sudah berhasil/);
  lock.acquire.mockRejectedValueOnce(Object.assign(new Error('WriteConflict'), { code: 112 }));
  await expect(service.commitImport('PAYMENT_METHOD', file, 'site', 'actor', preview.previewToken)).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(createPaymentMethod).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
});

test('template reloads eligible site references and never saves a row', async () => {
  const template = await service.getTemplate('NUMBER_FORMAT', 'site');
  expect(template.filename).toBe('template-impor-penomoran-dokumen.xlsx');
  const workbook = await new ExcelJS.Workbook().xlsx.load(template.buffer);
  expect(workbook.getWorksheet('Template Penomoran').getCell('D6').value).toBe('');
  expect(workbook.getWorksheet('Referensi Jenis Dokumen').getCell('A2').value).toBe('Faktur penjualan');
  expect(createNumberFormat).not.toHaveBeenCalled();
});
