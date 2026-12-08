const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { Tax } = require('../tax/tax.model');
const { Tag } = require('../tag/tag.model');
const { User } = require('../../models/user.model');
const common = require('./pettyCash.common');
const { EXPENSE_CATEGORY_IDS, POCKET_TYPE } = require('./pettyCash.constant');

/** Types a user can pick when adding a pocket to a fund (the cash pocket is created with the fund). */
const POCKET_TYPE_OPTIONS = [
  { value: POCKET_TYPE.BANK, label: 'Rekening Bank' },
  { value: POCKET_TYPE.EWALLET, label: 'E-Wallet / Kartu Prabayar' },
];

const toOption = (account) => ({ id: account.id, accountNumber: account.accountNumber, name: account.name });

/**
 * Options for the petty cash forms, so petty cash roles do not need the menus of the master data
 * (accounts, taxes, tags, users). Only what the forms accept is returned:
 * - expenseAccounts: postable accounts in an expense category (voucher and settlement lines)
 * - bankAccounts: postable Kas & Bank accounts not used by an open fund: the bank for funding, pagu changes
 *   and reimbursements, and the account of a new fund
 * - taxes: taxes with a purchase account (only usable with a tax invoice number)
 * - tags: expense line tags
 * - users: active users of the site (custodian, witness)
 * - pocketTypes: types of a non-cash pocket of a fund (`type` of a pocket)
 * @param {string} site
 */
const getLookups = async (site) => {
  const expenseCategories = await CategoryAccount.find({ categoryID: { $in: EXPENSE_CATEGORY_IDS } }, { _id: 1 }).setOptions(
    {
      autopopulate: false,
    }
  );
  const incomeCategories = await CategoryAccount.find({ categoryID: { $in: ['PDP', 'PLN'] } }, { _id: 1 }).setOptions({
    autopopulate: false,
  });
  // a head account only groups its sub accounts, so it is not postable
  const postable = { site, isArchived: { $ne: true }, level: { $ne: 'header' }, 'subAccount.0': { $exists: false } };
  const select = { accountNumber: 1, name: 1 };
  const [expenseAccounts, incomeAccounts, cashAccounts, openFundAccounts, taxes, tags, users] = await Promise.all([
    Account.find({ ...postable, category: { $in: expenseCategories.map((c) => c._id) } }, select)
      .setOptions({ autopopulate: false })
      .sort({ accountNumber: 1 }),
    Account.find({ ...postable, category: { $in: incomeCategories.map((c) => c._id) } }, select)
      .setOptions({ autopopulate: false })
      .sort({ accountNumber: 1 }),
    Account.find({ ...postable, isBankAndCash: true }, select)
      .setOptions({ autopopulate: false })
      .sort({ accountNumber: 1 }),
    common.openFundAccountIds(site),
    Tax.find({ site, purchaseAccount: { $ne: null } }, { name: 1, rate: 1 })
      .setOptions({ autopopulate: false })
      .sort({ name: 1 }),
    Tag.find({ site }, { name: 1, color: 1 }).setOptions({ autopopulate: false }).sort({ name: 1 }),
    User.find({ site, isActive: { $ne: false } }, { name: 1, email: 1 })
      .setOptions({ autopopulate: false })
      .sort({ name: 1 }),
  ]);
  const openFund = new Set(openFundAccounts);
  return {
    expenseAccounts: expenseAccounts.map(toOption),
    incomeAccounts: incomeAccounts.map(toOption),
    bankAccounts: cashAccounts.filter((a) => !openFund.has(String(a._id))).map(toOption),
    taxes: taxes.map((t) => ({ id: t.id, name: t.name, rate: t.rate })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    users: users.map((u) => ({ id: u.id, name: u.name, email: u.email })),
    pocketTypes: POCKET_TYPE_OPTIONS,
  };
};

module.exports = { getLookups };
