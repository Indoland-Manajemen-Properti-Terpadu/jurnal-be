jest.mock('mongoose', () => ({
  Types: {
    ObjectId: Object.assign(
      function ObjectId(value) {
        this.value = value;
      },
      { isValid: () => true }
    ),
  },
}));
jest.mock('../../../src/modules/product/product.model', () => ({
  Product: Object.assign(jest.fn(), { findOne: jest.fn() }),
}));
jest.mock('../../../src/modules/productCategory/productCategory.model', () => ({
  ProductCategory: { create: jest.fn(), findOne: jest.fn() },
}));
jest.mock('../../../src/modules/unit/unit.model', () => ({
  Unit: Object.assign(jest.fn(), {
    findOne: jest.fn(),
    findById: jest.fn(),
    hydrate: jest.fn(),
    collection: { findOne: jest.fn() },
  }),
}));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: { findOne: jest.fn(), create: jest.fn() } }));
jest.mock('../../../src/modules/stock/stockOpname.model', () => ({ StockOpname: {} }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: {} }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: {} }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  assertPostableAccounts: jest.fn(),
  accountFlags: jest.fn(),
}));
jest.mock('../../../src/utils/multer', () => ({ removeFile: jest.fn() }));

const { Product } = require('../../../src/modules/product/product.model');
const { ProductCategory } = require('../../../src/modules/productCategory/productCategory.model');
const { Unit } = require('../../../src/modules/unit/unit.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { createProduct } = require('../../../src/modules/product/product.service');
const { createProductCategory } = require('../../../src/modules/productCategory/productCategory.service');
const { createUnit } = require('../../../src/modules/unit/unit.service');
const { removeFile } = require('../../../src/utils/multer');
const { validateUpload, commit } = require('../../../src/modules/productImport/productImport.validations');

const session = { id: 'session' };
const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
  then: (resolve) => Promise.resolve(value).then(resolve),
});

beforeEach(() => {
  jest.clearAllMocks();
  Product.findOne.mockReturnValue(query(null));
  ProductCategory.findOne.mockReturnValue(query(null));
  Unit.findOne.mockReturnValue(query(null));
  Unit.collection.findOne.mockResolvedValue(null);
  Product.mockImplementation((payload) => ({ ...payload, save: jest.fn().mockResolvedValue(undefined) }));
  Unit.mockImplementation((payload) => ({ ...payload, save: jest.fn().mockResolvedValue(undefined) }));
});

test('real product create keeps uniqueness checks, account guards and save in the import session', async () => {
  Account.find.mockReturnValue(query([{ _id: 'account', category: { categoryID: 'BOP' } }]));
  const product = await createProduct({ site: 'site', name: 'Baru', buyingInfo: { purchaseAccount: 'account' } }, session);
  expect(product.save).toHaveBeenCalledWith({ session });
  expect(Product.findOne.mock.results[0].value.session).toHaveBeenCalledWith(session);
  expect(Account.find.mock.results[0].value.session).toHaveBeenCalledWith(session);
  expect(assertPostableAccounts).toHaveBeenCalledWith(expect.arrayContaining(['account']), { session });
});

test('real category create checks duplicates and creates its document in the import session', async () => {
  ProductCategory.create.mockResolvedValue([{ _id: 'category' }]);
  const payload = { site: 'site', name: 'Kategori', isActive: true };
  await expect(createProductCategory(payload, session)).resolves.toEqual({ _id: 'category' });
  expect(ProductCategory.create).toHaveBeenCalledWith([payload], { session });
  expect(ProductCategory.findOne.mock.results[0].value.session).toHaveBeenCalledWith(session);
});

test('real unit create and deleted-unit restoration share the import session', async () => {
  const unit = await createUnit({ site: 'site', name: 'PCS' }, session);
  expect(unit.save).toHaveBeenCalledWith({ session });
  expect(Unit.collection.findOne).toHaveBeenCalledWith(expect.objectContaining({ name: 'PCS', deleted: true }), { session });
  const restored = { _id: 'unit', $session: jest.fn(), restore: jest.fn().mockResolvedValue(undefined) };
  Unit.collection.findOne.mockResolvedValue({ _id: 'unit', name: 'BOX', deleted: true });
  Unit.hydrate.mockReturnValue(restored);
  Unit.findById.mockReturnValue(query(restored));
  await createUnit({ site: 'site', name: 'BOX' }, session);
  expect(restored.$session).toHaveBeenCalledWith(session);
  expect(restored.restore).toHaveBeenCalledTimes(1);
  expect(Unit.findById.mock.results[0].value.session).toHaveBeenCalledWith(session);
});

test('request validation rejects missing approval or injected site and cleans up uploaded files', async () => {
  const req = { file: { path: '/uploads/file.csv', originalname: 'file.csv' }, body: { site: 'other-site' } };
  const next = jest.fn();
  await validateUpload(commit)(req, {}, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  expect(removeFile).toHaveBeenCalledWith('/uploads/file.csv');
});
