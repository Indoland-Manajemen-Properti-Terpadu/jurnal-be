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

const query = (value) => Object.assign(Promise.resolve(value), { setOptions: jest.fn().mockReturnThis() });

test('withdrawal destination starts empty and is created for existing sites without changing configured mappings', async () => {
  const configured = [];
  Account.find.mockResolvedValue([]);
  AccountMapping.findOne.mockImplementation(({ key }) => {
    if (key === 'midtrans_withdrawal_destination') return query(null);
    const existing = {
      key,
      group: service.DEFAULT_ACCOUNT_MAPPINGS.find((item) => item.key === key).group,
      account: 'configured-account',
      save: jest.fn(),
    };
    configured.push(existing);
    return query(existing);
  });
  await service.seedAccountMappings('site');
  expect(AccountMapping.create).toHaveBeenCalledWith(
    [
      {
        site: 'site',
        key: 'midtrans_withdrawal_destination',
        label: 'Akun Tujuan Withdrawal Midtrans',
        group: 'other',
        isDebit: true,
        account: null,
      },
    ],
    {}
  );
  configured.forEach((mapping) => expect(mapping.save).not.toHaveBeenCalled());
  expect(assertPostableAccounts).not.toHaveBeenCalled();
});
