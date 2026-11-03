const mongoose = require('mongoose');
const setupTestDB = require('../utils/setupTestDB');
const { Account } = require('../../src/modules/account/account.model');
const { CategoryAccount } = require('../../src/modules/categoryAccount/categoryAccount.model');

setupTestDB();

describe('Account isBankAndCash', () => {
  let bank;
  let receivable;
  const site = new mongoose.Types.ObjectId();

  const build = (n, category, extra = {}) => ({
    name: `Acc ${n}`,
    accountNumber: `1-${n}`,
    category: category.id,
    site,
    ...extra,
  });

  beforeEach(async () => {
    bank = await CategoryAccount.create({ categoryID: 'KB', name: 'Kas & Bank', isDebit: true });
    receivable = await CategoryAccount.create({ categoryID: 'AP', name: 'Akun Piutang', isDebit: true });
  });

  test('is true for the Kas & Bank category', async () => {
    const account = await Account.create(build(1, bank));
    expect(account.isBankAndCash).toBe(true);
  });

  test('is false for other categories even when set manually', async () => {
    const account = await Account.create(build(2, receivable, { isBankAndCash: true }));
    expect(account.isBankAndCash).toBe(false);
  });

  test('cannot be forced to false on a Kas & Bank account', async () => {
    const account = await Account.create(build(3, bank, { isBankAndCash: false }));
    expect(account.isBankAndCash).toBe(true);
  });

  test('follows the category when it changes', async () => {
    const account = await Account.create(build(4, receivable));
    account.category = bank.id;
    await account.save();
    expect((await Account.findById(account.id)).isBankAndCash).toBe(true);

    account.isBankAndCash = false;
    await account.save();
    expect((await Account.findById(account.id)).isBankAndCash).toBe(true);
  });
});
