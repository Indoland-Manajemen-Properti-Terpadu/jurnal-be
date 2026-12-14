jest.mock('mongoose', () => ({}));
jest.mock('../../../src/models', () => ({ Site: {}, User: {}, AccessRole: {} }));
jest.mock('../../../src/modules/product/product.model', () => ({ Product: { findOne: jest.fn(), create: jest.fn() } }));
jest.mock('../../../src/modules/productCategory/productCategory.model', () => ({
  ProductCategory: { find: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/unit/unit.model', () => ({ Unit: { find: jest.fn(), create: jest.fn() } }));
jest.mock('../../../src/modules/paymentMethod/paymentMethod.model', () => ({
  PaymentMethod: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: {} }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: {} }));
jest.mock('../../../src/modules/account/account.service', () => ({}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ seedAccountMappings: jest.fn() }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({ assertPostableAccounts: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));

const service = require('../../../src/services/site.service');
const { Product } = require('../../../src/modules/product/product.model');
const { ProductCategory } = require('../../../src/modules/productCategory/productCategory.model');
const { Unit } = require('../../../src/modules/unit/unit.model');
const { PaymentMethod } = require('../../../src/modules/paymentMethod/paymentMethod.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const settings = require('../../../src/modules/setting/setting.service');

const accounts = [
  '4-10003',
  '1-10103',
  '4-10002',
  '1-10104',
  '4-10001',
  '1-10101',
  '2-30000',
  '1-10102',
  '1-10005',
  '8-10002',
  '1-10004',
  '2-40008',
].map((number) => ({ _id: number, accountNumber: number }));
const session = { kind: 'seed-transaction' };
let active;
let maxActive;
let writes;
let queries;

beforeEach(() => {
  jest.clearAllMocks();
  active = 0;
  maxActive = 0;
  writes = [];
  queries = [];
  const query = (value) =>
    Object.assign(Promise.resolve(value), {
      session: (valueSession) => {
        queries.push(valueSession);
        return Promise.resolve(value);
      },
    });
  const storage = new Map();
  [Unit, ProductCategory, Product, PaymentMethod].forEach((model) => {
    storage.set(model, []);
    model.create.mockImplementation(async ([body], options) => {
      active += 1;
      maxActive = Math.max(active, maxActive);
      writes.push({ model, body, options });
      await Promise.resolve();
      active -= 1;
      const doc = { ...body, _id: `${writes.length}` };
      storage.get(model).push(doc);
      return [doc];
    });
    if (model.find) model.find.mockImplementation(() => query(storage.get(model)));
    if (model.findOne) model.findOne.mockImplementation(() => query(null));
  });
  Account.find.mockReturnValue(query(accounts));
});

test('new-site defaults run sequentially in the supplied session, and mapping points at newly created accounts', async () => {
  await service.initSiteDefaults('site', session);
  expect(maxActive).toBe(1);
  expect(writes.every((write) => write.options.session === session && write.body.site === 'site')).toBe(true);
  expect(queries.every((querySession) => querySession === session)).toBe(true);
  expect(Unit.create).toHaveBeenCalledTimes(3);
  expect(ProductCategory.create).toHaveBeenCalledTimes(3);
  expect(Product.create).toHaveBeenCalledTimes(5);
  expect(PaymentMethod.create).toHaveBeenCalledTimes(6);
  expect(assertPostableAccounts).toHaveBeenCalledTimes(2);
  expect(assertPostableAccounts).toHaveBeenCalledWith(
    accounts.map((account) => account._id),
    { session }
  );
  expect(settings.seedAccountMappings).toHaveBeenCalledWith('site', { session, forceReset: true });
  const product = writes.find((write) => write.body.external_code === 'water_utility').body;
  expect(product.sellingInfo).toMatchObject({ salesAccount: '4-10003', accountReceivable: '1-10103' });
  expect(writes.find((write) => write.body.external_id === 'proapps-deposit').body.defaultAccount).toBe('2-40008');
});

test('a failed default insert stops remaining seeds and propagates to the caller transaction', async () => {
  PaymentMethod.create.mockRejectedValue(new Error('seed insert failed'));
  await expect(service.initSiteDefaults('site', session)).rejects.toThrow('seed insert failed');
  expect(PaymentMethod.create).toHaveBeenCalledTimes(1);
  expect(settings.seedAccountMappings).not.toHaveBeenCalled();
});
