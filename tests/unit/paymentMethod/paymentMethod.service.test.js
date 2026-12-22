jest.mock('mongoose', () => {
  const ObjectId = jest.fn((value) => value);
  ObjectId.isValid = () => true;
  return { Types: { ObjectId } };
});
jest.mock('../../../src/modules/paymentMethod/paymentMethod.model', () => ({
  PaymentMethod: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
const { PaymentMethod } = require('../../../src/modules/paymentMethod/paymentMethod.model');
const { Account } = require('../../../src/modules/account/account.model');
const service = require('../../../src/modules/paymentMethod/paymentMethod.service');

beforeEach(() => jest.clearAllMocks());
const accountQuery = (accounts) => ({
  setOptions: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(accounts),
});

test('update rejects archived account before save', async () => {
  const save = jest.fn();
  PaymentMethod.findOne.mockResolvedValue({ adminFee: 100, save });
  Account.find.mockReturnValue(accountQuery([{ _id: 'a', site: 'demo', isArchived: true, category: { categoryID: 'KB' } }]));
  await expect(service.updatePaymentMethodById('pm', { defaultAccount: 'a' }, 'demo')).rejects.toThrow(/diarsipkan/);
  expect(save).not.toHaveBeenCalled();
});

test('update clears fee reference when admin fee becomes zero', async () => {
  const pm = { adminFee: 100, feeAccount: 'a', save: jest.fn() };
  PaymentMethod.findOne.mockResolvedValue(pm);
  await service.updatePaymentMethodById('pm', { adminFee: 0 }, 'demo');
  expect(pm.feeAccount).toBeNull();
  expect(pm.save).toHaveBeenCalled();
});

test('explicit null is preserved on create without injecting AR mapping', async () => {
  PaymentMethod.findOne.mockReturnValue({
    collation: jest.fn().mockReturnThis(),
    session: jest.fn().mockResolvedValue(null),
  });
  await service.createPaymentMethod({ site: 'demo', defaultAccount: null });
  expect(PaymentMethod.create).toHaveBeenCalledWith({ site: 'demo', defaultAccount: null, feeAccount: null });
  expect(Account.find).not.toHaveBeenCalled();
});

test('partial update preserves the seeded Proapps deposit settlement category', async () => {
  const pm = { external_id: 'proapps-deposit', adminFee: 0, save: jest.fn() };
  PaymentMethod.findOne.mockResolvedValue(pm);
  Account.find.mockReturnValue(accountQuery([{ _id: 'a', site: 'demo', category: { categoryID: 'KLL' } }]));
  await service.updatePaymentMethodById('pm', { defaultAccount: 'a' }, 'demo');
  expect(pm.save).toHaveBeenCalled();
});
