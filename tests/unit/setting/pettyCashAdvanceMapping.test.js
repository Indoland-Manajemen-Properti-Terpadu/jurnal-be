jest.mock('../../../src/models/site.model', () => ({ Site: { findById: jest.fn() } }));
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
  AccountMapping: { findOne: jest.fn(), findById: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { findOne: jest.fn(), find: jest.fn() } }));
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
const coa = require('../../../src/models/migrations/account_migrations_data.json');

const query = (value) =>
  Object.assign(Promise.resolve(value), {
    setOptions: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
  });
const defaultAccount = () => ({
  _id: 'ADV',
  accountNumber: '1-10110',
  category: { categoryID: 'AR', isDebit: true },
  subAccount: [],
});
let mapping;

beforeEach(() => {
  jest.clearAllMocks();
  mapping = { key: 'petty_cash_advance', group: 'other', isDebit: true, account: null, save: jest.fn() };
  AccountMapping.findOne.mockImplementation(({ key }) =>
    query(
      !key || key === 'petty_cash_advance'
        ? mapping
        : {
            key,
            group: service.DEFAULT_ACCOUNT_MAPPINGS.find((item) => item.key === key).group,
            account: key === 'purchase_unbilled_payable' ? null : 'OTHER',
            save: jest.fn(),
          }
    )
  );
  Account.find.mockReturnValue(query([defaultAccount()]));
  AccountMapping.findById.mockReturnValue({ setOptions: () => ({ populate: async () => mapping }) });
});

test('employee advance defaults to the requested leaf account in the seeded COA', () => {
  expect(coa.find((item) => item.accountNumber === '1-10110')).toEqual(
    expect.objectContaining({ categoryId: 'AR', isBankAndCash: false })
  );
  expect(coa.some((item) => item.parentAccountNumber === '1-10110')).toBe(false);
  expect(service.DEFAULT_ACCOUNT_MAPPINGS.find((item) => item.key === 'petty_cash_advance')).toEqual({
    key: 'petty_cash_advance',
    label: 'Uang Muka Karyawan (Kasbon Kas Kecil)',
    group: 'other',
    isDebit: true,
    accountNumber: '1-10110',
  });
});

test('seeding creates the mapping with the site default and validates postability', async () => {
  mapping = null;
  await service.seedAccountMappings('site');
  expect(Account.find).toHaveBeenCalledWith(expect.objectContaining({ site: 'site' }));
  expect(AccountMapping.create).toHaveBeenCalledWith(
    [expect.objectContaining({ site: 'site', key: 'petty_cash_advance', account: 'ADV' })],
    {}
  );
  expect(assertPostableAccounts).toHaveBeenCalledWith(['ADV'], { session: null });
});

test('seeding fills an empty mapping in the caller transaction', async () => {
  const session = { task: 'transaction' };
  await service.seedAccountMappings('site', { session });
  expect(mapping.account).toBe('ADV');
  expect(mapping.save).toHaveBeenCalledWith({ session });
  expect(assertPostableAccounts).toHaveBeenCalledWith(['ADV'], { session });
});

test('seeding preserves a configured account, including an unpopulated reference', async () => {
  mapping.account = 'CUSTOM';
  await service.seedAccountMappings('site');
  expect(mapping.account).toBe('CUSTOM');
  expect(mapping.save).not.toHaveBeenCalled();
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});

test.each([
  null,
  { ...defaultAccount(), subAccount: ['child'] },
  { ...defaultAccount(), isArchived: true },
  { ...defaultAccount(), category: { categoryID: 'BOP', isDebit: true } },
])('seeding leaves an empty advance mapping unchanged for invalid default: %j', async (account) => {
  Account.find.mockReturnValue(query(account ? [account] : []));
  await service.seedAccountMappings('site');
  expect(mapping.account).toBeNull();
  expect(mapping.save).not.toHaveBeenCalled();
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});

test('an explicit reset restores the requested default account', async () => {
  mapping.account = 'CUSTOM';
  await service.seedAccountMappings('site', { forceReset: true });
  expect(mapping.account).toBe('ADV');
  expect(mapping.save).toHaveBeenCalled();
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
