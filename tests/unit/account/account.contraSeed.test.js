jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));

const seedAccounts = require('../../../src/models/migrations/account_migrations_data.json');
const { getNormalBalance, accountFlags } = require('../../../src/modules/account/account.hierarchy');

// category sides from category_account.migration.js (that file loads mongoose, so the sides are repeated here)
const CATEGORY_IS_DEBIT = { AR: true, PDP: false, HPP: true };

const seedAccount = (accountNumber) => {
  const account = seedAccounts.find((a) => a.accountNumber === accountNumber);
  return { ...account, category: { isDebit: CATEGORY_IS_DEBIT[account.categoryId] } };
};

describe('normal balance of the seeded contra accounts (opening balance table)', () => {
  test.each([
    ['1-10201', 'credit'], // Cadangan Kerugian Piutang: contra asset
    ['4-30000', 'debit'], // Diskon Penjualan: contra revenue
    ['4-30001', 'debit'], // Retur Penjualan: contra revenue
    ['5-10003', 'credit'], // Diskon Pembelian: contra cost of goods sold
    ['5-10004', 'credit'], // Retur Pembelian: contra cost of goods sold
  ])('%s has normal balance %s', (accountNumber, side) => {
    const account = seedAccount(accountNumber);
    expect(account.isContra).toBe(true);
    expect(getNormalBalance(account)).toBe(side);
    expect(accountFlags(account).normalBalance).toBe(side);
  });
});
