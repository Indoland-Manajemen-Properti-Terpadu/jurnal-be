jest.mock('mongoose', () => ({ startSession: jest.fn() }));
jest.mock('../../../src/config/config', () => ({ jwt: { secret: 'unit-test-product-import' } }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/utils/multer', () => ({ readFile: jest.fn(), removeFile: jest.fn() }));
jest.mock('../../../src/modules/product/product.model', () => ({ Product: { find: jest.fn() } }));
jest.mock('../../../src/modules/productCategory/productCategory.model', () => ({ ProductCategory: { find: jest.fn() } }));
jest.mock('../../../src/modules/unit/unit.model', () => ({ Unit: { find: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: { find: jest.fn() } }));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/modules/product/product.service', () => ({ createProduct: jest.fn() }));
jest.mock('../../../src/modules/productCategory/productCategory.service', () => ({ createProductCategory: jest.fn() }));
jest.mock('../../../src/modules/unit/unit.service', () => ({ createUnit: jest.fn() }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/modules/dataImport/importBatch.service', () => ({
  assertAvailable: jest.fn(),
  ensureIndexes: jest.fn(),
  claim: jest.fn(),
}));

jest.mock('../../../src/modules/warehouse/warehouse.service', () => ({
  createWarehouse: jest.fn(),
  getUsedWarehouseCodes: jest.fn().mockResolvedValue([]),
}));
jest.mock('../../../src/modules/contact/contact.service', () => ({ createImportedContact: jest.fn() }));
jest.mock('../../../src/modules/warehouse/warehouse.model', () => ({ Warehouse: { find: jest.fn() } }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { find: jest.fn() } }));
jest.mock('../../../src/modules/contact/contactGroup.model', () => ({ ContactGroup: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: { find: jest.fn() } }));
jest.mock('../../../src/models/user.model', () => ({ User: { find: jest.fn() } }));
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { Warehouse } = require('../../../src/modules/warehouse/warehouse.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { ContactGroup } = require('../../../src/modules/contact/contactGroup.model');
const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { User } = require('../../../src/models/user.model');
const { createWarehouse } = require('../../../src/modules/warehouse/warehouse.service');
const { createImportedContact } = require('../../../src/modules/contact/contact.service');
const { context, validValues } = require('./import.fixtures');
const { readFile, removeFile } = require('../../../src/utils/multer');
const { Product } = require('../../../src/modules/product/product.model');
const { ProductCategory } = require('../../../src/modules/productCategory/productCategory.model');
const { Unit } = require('../../../src/modules/unit/unit.model');
const { Tax } = require('../../../src/modules/tax/tax.model');
const { Tag } = require('../../../src/modules/tag/tag.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { createProduct } = require('../../../src/modules/product/product.service');
const { createProductCategory } = require('../../../src/modules/productCategory/productCategory.service');
const { createUnit } = require('../../../src/modules/unit/unit.service');
const { getDecimalPrecision } = require('../../../src/modules/setting/setting.service');
const receipts = require('../../../src/modules/dataImport/importBatch.service');
const service = require('../../../src/modules/productImport/productImport.service');
const { DEFINITIONS } = require('../../../src/modules/productImport/productImport.columns');

const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
const file = { path: '/uploads/unit.csv', originalname: 'import.csv' };
const csv = (source) => readFile.mockReturnValue(Buffer.from(source));
const creators = {
  PRODUCT: createProduct,
  PRODUCT_CATEGORY: createProductCategory,
  UNIT: createUnit,
  WAREHOUSE: createWarehouse,
  CONTACT: createImportedContact,
};
let session;
beforeEach(() => {
  jest.clearAllMocks();
  [Product, ProductCategory, Unit, Tax, Tag, Account, Warehouse, Contact, ContactGroup, AccountMapping, User].forEach(
    (Model) => Model.find.mockReturnValue(query([]))
  );
  [
    [ProductCategory, context.categories],
    [Tax, context.taxes],
    [Account, context.accounts],
  ].forEach(([Model, rows]) => Model.find.mockReturnValue(query(rows)));
  Object.values(creators).forEach((create) => create.mockReset().mockResolvedValue({ _id: 'created' }));
  receipts.assertAvailable.mockReset().mockResolvedValue(undefined);
  receipts.claim.mockReset().mockResolvedValue(undefined);
  assertPostableAccounts.mockReset().mockResolvedValue(undefined);
  getDecimalPrecision.mockResolvedValue(3);
  session = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    abortTransaction: jest.fn(),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
});

const expectCreated = (kind, name, nth) => {
  const expected = expect.objectContaining({ [kind === 'CONTACT' ? 'displayName' : 'name']: name, site: 'site-a' });
  const args = kind === 'WAREHOUSE' ? [expected, 'site-a', 'actor', session] : [expected, session];
  if (nth) expect(creators[kind]).toHaveBeenNthCalledWith(nth, ...args);
  else expect(creators[kind]).toHaveBeenCalledWith(...args);
};
const validCSV = (kind) => {
  if (kind === 'PRODUCT') Unit.find.mockReturnValue(query(context.units));
  const a = validValues(kind, 'Baru A');
  const b = validValues(kind, 'Baru B');
  const keys = Object.keys(a);
  csv([keys.join(','), ...[a, b].map((values) => keys.map((key) => values[key]).join(','))].join('\n'));
};
test.each(Object.keys(DEFINITIONS))('%s previews without writes and commits every row in one session', async (kind) => {
  validCSV(kind);
  const preview = await service.previewImport(kind, file, 'site-a', 'actor');
  expect(preview).toMatchObject({ totalRows: 2, validRows: 2, invalidRows: 0, canImport: true, precision: 3 });
  expect(mongoose.startSession).not.toHaveBeenCalled();
  expect(creators[kind]).not.toHaveBeenCalled();
  expect(await service.commitImport(kind, file, 'site-a', 'actor', preview.previewToken)).toEqual({
    imported: 2,
    importedLines: 2,
    failed: 0,
  });
  expectCreated(kind, 'Baru A', 1);
  expectCreated(kind, 'Baru B', 2);
  expect(receipts.claim).toHaveBeenCalledWith(expect.objectContaining({ kind, site: 'site-a', imported: 2 }), session);
  expect(session.commitTransaction).toHaveBeenCalledTimes(1);
  expect(session.abortTransaction).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
  expect(removeFile).toHaveBeenCalledTimes(2);
});
test.each(Object.keys(DEFINITIONS))('%s downloaded workbook can be filled, previewed and committed', async (kind) => {
  if (kind === 'PRODUCT') Unit.find.mockReturnValue(query(context.units));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await service.getTemplateBuffer(kind, 'site-a'));
  const values = validValues(kind, 'Dari template');
  DEFINITIONS[kind].columns.forEach((column, index) => {
    if (values[column.key]) workbook.getWorksheet(DEFINITIONS[kind].sheet).getCell(6, index + 1).value = values[column.key];
  });
  readFile.mockReturnValue(Buffer.from(await workbook.xlsx.writeBuffer()));
  const excelFile = { ...file, originalname: 'import.xlsx' };
  const preview = await service.previewImport(kind, excelFile, 'site-a', 'actor');
  expect(preview.canImport).toBe(true);
  await service.commitImport(kind, excelFile, 'site-a', 'actor', preview.previewToken);
  expectCreated(kind, 'Dari template');
});

test('preview rounds price responses once while commit saves the original decimal price', async () => {
  Unit.find.mockReturnValue(query(context.units));
  csv(
    'Product Name,Kategori,Jenis,Sales Price,Is Sold,Satuan Jual,Akun Penjualan,Akun Piutang,Lacak Stok\nProduk,Utility,Jasa,12.34567,Ya,PCS,4-10001,1-20001,Tidak\n'
  );
  const preview = await service.previewImport('PRODUCT', file, 'site-a', 'actor');
  expect(preview.rows[0].values.salesPrice).toBe(12.346);
  expect(getDecimalPrecision).toHaveBeenCalledTimes(1);
  await service.commitImport('PRODUCT', file, 'site-a', 'actor', preview.previewToken);
  expect(createProduct).toHaveBeenCalledWith(
    expect.objectContaining({ sellingInfo: expect.objectContaining({ unitPrice: 12.34567 }) }),
    session
  );
  expect(assertPostableAccounts).toHaveBeenCalledWith(expect.any(Array), { session, force: true });
});

test('invalid rows retain field errors and cannot be committed', async () => {
  csv('Unit Name\nPCS\npcs\n');
  const preview = await service.previewImport('UNIT', file, 'site-a', 'actor');
  expect(preview).toMatchObject({ canImport: false, invalidRows: 2, previewToken: null });
  expect(preview.rows[0].errors[0].field).toBe('name');
  await expect(service.commitImport('UNIT', file, 'site-a', 'actor', preview.previewToken)).rejects.toThrow(
    'Pratinjau tidak valid'
  );
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('revalidates current-site data after preview before any writes', async () => {
  csv('Unit Name\nPCS\n');
  const preview = await service.previewImport('UNIT', file, 'site-a', 'actor');
  Unit.find.mockReturnValue(query([{ name: 'PCS' }]));
  await expect(service.commitImport('UNIT', file, 'site-a', 'actor', preview.previewToken)).rejects.toThrow('Data berubah');
  expect(createUnit).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
  expect(session.abortTransaction).toHaveBeenCalledTimes(1);
});

test.each(['site', 'actor', 'file', 'kind'])('approval remains bound to its %s', async (change) => {
  csv('Unit Name\nPCS\n');
  const preview = await service.previewImport('UNIT', file, 'site-a', 'actor');
  if (change === 'file') csv('Unit Name\nBOX\n');
  await expect(
    service.commitImport(
      change === 'kind' ? 'PRODUCT' : 'UNIT',
      file,
      change === 'site' ? 'site-b' : 'site-a',
      change === 'actor' ? 'other' : 'actor',
      preview.previewToken
    )
  ).rejects.toThrow('Pratinjau tidak valid');
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('a duplicate receipt or a later write failure rolls back the entire import', async () => {
  csv('Unit Name\nPCS\nBOX\n');
  const preview = await service.previewImport('UNIT', file, 'site-a', 'actor');
  receipts.claim.mockRejectedValueOnce(new Error('File sudah diimport'));
  await expect(service.commitImport('UNIT', file, 'site-a', 'actor', preview.previewToken)).rejects.toThrow(
    'sudah diimport'
  );
  expect(createUnit).not.toHaveBeenCalled();
  createUnit.mockResolvedValueOnce({ _id: 'first' }).mockRejectedValueOnce(new Error('Gagal baris kedua'));
  await expect(service.commitImport('UNIT', file, 'site-a', 'actor', preview.previewToken)).rejects.toThrow('baris kedua');
  expect(session.abortTransaction).toHaveBeenCalledTimes(2);
  expect(session.commitTransaction).not.toHaveBeenCalled();
});

test('every reference query is scoped to the authenticated site, and no integration database is used', async () => {
  validCSV('PRODUCT');
  await service.previewImport('PRODUCT', file, 'site-a', 'actor');
  [Product, ProductCategory, Unit, Tax, Tag, Account].forEach((Model) => {
    expect(Model.find).toHaveBeenCalledWith(expect.objectContaining({ site: 'site-a', deleted: { $ne: true } }));
  });
  expect(removeFile).toHaveBeenCalledWith(file.path);
});

test('PRO-186 mixed valid/ambiguous price rows cannot receive approval or write products', async () => {
  Unit.find.mockReturnValue(query(context.units));
  csv(
    'Nama Produk;Kategori;Jenis;Dijual;Harga Jual;Satuan Jual;Akun Penjualan;Akun Piutang;Lacak Stok\nValid;Utility;Jasa;Ya;10000;PCS;4-10001;1-20001;Tidak\nAmbigu;Utility;Jasa;Ya;10.000;PCS;4-10001;1-20001;Tidak'
  );
  const preview = await service.previewImport('PRODUCT', file, 'site-a', 'actor');
  expect(preview).toMatchObject({ totalRows: 2, validRows: 1, invalidRows: 1, canImport: false, previewToken: null });
  expect(preview.rows[1]).toMatchObject({
    rowNumber: 3,
    values: { salesPrice: '10.000' },
    errors: expect.arrayContaining([expect.objectContaining({ field: 'salesPrice' })]),
  });
  await expect(service.commitImport('PRODUCT', file, 'site-a', 'actor', preview.previewToken)).rejects.toThrow(
    'Pratinjau tidak valid'
  );
  expect(createProduct).not.toHaveBeenCalled();
  expect(receipts.claim).not.toHaveBeenCalled();
});
