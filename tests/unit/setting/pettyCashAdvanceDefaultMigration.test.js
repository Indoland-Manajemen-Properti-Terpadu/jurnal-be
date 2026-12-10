jest.mock('../../../src/modules/setting/setting.model', () => ({
  AccountMapping: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { findOne: jest.fn() } }));
jest.mock('../../../src/models/site.model', () => ({ Site: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.service', () => ({
  DEFAULT_ACCOUNT_MAPPINGS: [
    {
      key: 'petty_cash_advance',
      label: 'Uang Muka Karyawan',
      group: 'other',
      isDebit: true,
      accountNumber: '1-10110',
    },
  ],
}));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({
  ...jest.requireActual('../../../src/modules/account/account.hierarchy'),
  assertPostableAccounts: jest.fn(),
}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn() }));

const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { Account } = require('../../../src/modules/account/account.model');
const { Site } = require('../../../src/models/site.model');
const { assertPostableAccounts } = require('../../../src/modules/account/account.hierarchy');
const { migrate } = require('../../../src/models/migrations/accountMapping.migration');

let mapping;
const account = { _id: 'ADV', category: { categoryID: 'AR', isDebit: true }, subAccount: [] };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mapping = { account: null, group: 'other', save: jest.fn() };
  Site.find.mockResolvedValue([{ _id: 'site', name: 'Site' }]);
  AccountMapping.findOne.mockImplementation(() => ({ setOptions: () => Promise.resolve(mapping) }));
  Account.findOne.mockResolvedValue(account);
});
afterEach(() => jest.restoreAllMocks());

test('startup fills an existing empty mapping from the same site and is idempotent', async () => {
  await migrate();
  await migrate();
  expect(Account.findOne).toHaveBeenCalledTimes(1);
  expect(Account.findOne).toHaveBeenCalledWith({
    accountNumber: '1-10110',
    site: 'site',
    level: { $ne: 'header' },
    'subAccount.0': { $exists: false },
  });
  expect(mapping.account).toBe('ADV');
  expect(mapping.save).toHaveBeenCalledTimes(1);
  expect(assertPostableAccounts).toHaveBeenCalledWith(['ADV']);
});

test('startup creates a missing mapping with default account 1-10110', async () => {
  mapping = null;
  await migrate();
  expect(AccountMapping.create).toHaveBeenCalledWith(
    expect.objectContaining({
      site: 'site',
      key: 'petty_cash_advance',
      account: 'ADV',
    })
  );
});

test('startup preserves an account already selected by the admin', async () => {
  mapping.account = 'CUSTOM';
  await migrate();
  expect(Account.findOne).not.toHaveBeenCalled();
  expect(mapping.account).toBe('CUSTOM');
  expect(mapping.save).not.toHaveBeenCalled();
});

test.each([
  null,
  { ...account, isArchived: true },
  { ...account, subAccount: ['child'] },
  { ...account, category: { categoryID: 'BOP', isDebit: true } },
])('startup skips a missing or inappropriate default: %j', async (invalid) => {
  Account.findOne.mockResolvedValue(invalid);
  await migrate();
  expect(mapping.account).toBeNull();
  expect(mapping.save).not.toHaveBeenCalled();
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});
