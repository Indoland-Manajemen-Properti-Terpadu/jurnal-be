jest.mock('mongoose', () => ({
  Types: {
    ObjectId: Object.assign(
      function ObjectId(value) {
        return value;
      },
      { isValid: () => true }
    ),
  },
}));
jest.mock('../../../src/modules/setting/setting.model', () => ({
  AccountMapping: { findOne: jest.fn(), findById: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: {} }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: {} }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn() }));

const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { Account } = require('../../../src/modules/account/account.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const service = require('../../../src/modules/setting/setting.service');

let mapping;

beforeEach(() => {
  jest.clearAllMocks();
  mapping = { key: 'petty_cash_advance', isDebit: true, save: jest.fn() };
  AccountMapping.findOne.mockResolvedValue(mapping);
  AccountMapping.findById.mockReturnValue({ setOptions: () => ({ populate: async () => mapping }) });
});

test('new advance mapping is available to Settings without guessing an existing COA account', () => {
  expect(service.DEFAULT_ACCOUNT_MAPPINGS.find((item) => item.key === 'petty_cash_advance')).toEqual({
    key: 'petty_cash_advance',
    label: 'Uang Muka Karyawan (Kasbon Kas Kecil)',
    group: 'other',
    isDebit: true,
    accountNumber: null,
  });
});

test('mapping accepts a current asset and checks postability before saving', async () => {
  Account.findOne.mockResolvedValue({ id: 'ADV', category: { categoryID: 'ALL', isDebit: true } });
  await service.updateAccountMapping('mapping', 'ADV', 'site');
  expect(mapping.account).toBe('ADV');
  expect(mapping.save).toHaveBeenCalledTimes(1);
  expect(assertPostableAccounts).toHaveBeenCalledWith(['ADV']);
});

test.each([
  { category: { categoryID: 'BOP', isDebit: true } },
  { category: { categoryID: 'AR', isDebit: true }, subAccount: ['child'] },
  { category: { categoryID: 'ALL', isDebit: true }, isArchived: true },
  { category: { categoryID: 'AR', isDebit: true }, isContra: true },
])('mapping rejects an inappropriate advance account: %j', async (account) => {
  Account.findOne.mockResolvedValue({ id: 'INVALID', ...account });
  await expect(service.updateAccountMapping('mapping', 'INVALID', 'site')).rejects.toThrow('Uang Muka Karyawan');
  expect(mapping.save).not.toHaveBeenCalled();
});
