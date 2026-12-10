jest.mock('../../../src/models/site.model', () => ({ Site: { findById: jest.fn() } }));
jest.mock('mongoose', () => ({ Types: { ObjectId: jest.fn((v) => v) } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: {} }));
jest.mock('../../../src/modules/purchaseOrder/purchaseOrder.model', () => ({ PurchaseOrder: {} }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: {} }));
jest.mock('../../../src/modules/account/account.hierarchy', () => ({}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const seedAccounts = require('../../../src/models/migrations/account_migrations_data.json');
const { DEFAULT_ACCOUNT_MAPPINGS } = require('../../../src/modules/setting/setting.service');

describe('Deposit Monthly seed (proapps unit deposits)', () => {
  const account = seedAccounts.find((a) => a.accountNumber === '2-40008');

  test('2-40008 is a postable liability under Deposit Tenant', () => {
    expect(account).toMatchObject({
      name: 'Deposit Monthly Unit',
      categoryId: 'KLL',
      level: 'sub',
      parentAccountNumber: '2-40000',
    });
    // a seed account must never be a head account
    expect(seedAccounts.some((a) => a.parentAccountNumber === '2-40008')).toBe(false);
  });

  test('the customer_deposit mapping defaults to 2-40008 on the credit side', () => {
    expect(DEFAULT_ACCOUNT_MAPPINGS.find((m) => m.key === 'customer_deposit')).toMatchObject({
      accountNumber: '2-40008',
      isDebit: false,
    });
  });
});
