jest.mock('mongoose', () => ({}));
jest.mock('../../../src/modules/setting/setting.model', () => ({
  AccountMapping: { findOne: jest.fn(), updateOne: jest.fn() },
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

const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { Account } = require('../../../src/modules/account/account.model');
const { Site } = require('../../../src/models/site.model');
const { fillDefaultAdvanceMappings } = require('../../../scripts/default-employee-advance-account');

let mapping;
const account = { _id: 'ADV', category: { categoryID: 'AR', isDebit: true }, subAccount: [] };

beforeEach(() => {
  jest.clearAllMocks();
  mapping = { _id: 'MAPPING', account: null };
  Site.find.mockResolvedValue([{ _id: 'site' }]);
  AccountMapping.findOne.mockImplementation(() => ({ setOptions: () => Promise.resolve(mapping) }));
  Account.findOne.mockResolvedValue(account);
  AccountMapping.updateOne.mockResolvedValue({ modifiedCount: 1, upsertedCount: 0 });
});

test('dry-run checks the default in the same site and changes nothing', async () => {
  expect(await fillDefaultAdvanceMappings()).toEqual({ eligible: 1, changed: 0, configured: 0, unavailable: 0 });
  expect(Account.findOne).toHaveBeenCalledWith({ site: 'site', accountNumber: '1-10110' });
  expect(AccountMapping.updateOne).not.toHaveBeenCalled();
});

test('apply fills an empty mapping only if still empty at write time', async () => {
  const result = await fillDefaultAdvanceMappings({ apply: true });
  expect(AccountMapping.updateOne).toHaveBeenCalledWith(
    { _id: 'MAPPING', account: null, deleted: false },
    { $set: { account: 'ADV' } }
  );
  expect(result.changed).toBe(1);
});

test('a concurrent admin selection is not overwritten or counted as changed', async () => {
  AccountMapping.updateOne.mockResolvedValue({ modifiedCount: 0 });
  expect((await fillDefaultAdvanceMappings({ apply: true })).changed).toBe(0);
});

test('apply creates a missing mapping using insert-only defaults', async () => {
  mapping = null;
  AccountMapping.updateOne.mockResolvedValue({ upsertedCount: 1 });
  expect((await fillDefaultAdvanceMappings({ apply: true })).changed).toBe(1);
  expect(AccountMapping.updateOne).toHaveBeenCalledWith(
    { site: 'site', key: 'petty_cash_advance', deleted: false },
    { $setOnInsert: expect.objectContaining({ account: 'ADV', site: 'site', key: 'petty_cash_advance' }) },
    { upsert: true, runValidators: true }
  );
});

test('configured mappings are preserved and repeat runs do nothing', async () => {
  mapping.account = 'CUSTOM';
  await fillDefaultAdvanceMappings({ apply: true });
  expect((await fillDefaultAdvanceMappings({ apply: true })).configured).toBe(1);
  expect(Account.findOne).not.toHaveBeenCalled();
  expect(AccountMapping.updateOne).not.toHaveBeenCalled();
});

test.each([
  null,
  { ...account, isArchived: true },
  { ...account, subAccount: ['child'] },
  { ...account, category: { categoryID: 'BOP', isDebit: true } },
])('missing or invalid default is counted and skipped: %j', async (invalid) => {
  Account.findOne.mockResolvedValue(invalid);
  expect((await fillDefaultAdvanceMappings({ apply: true })).unavailable).toBe(1);
  expect(AccountMapping.updateOne).not.toHaveBeenCalled();
});
