/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { Account } = require('../../modules/account/account.model');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');
const { Site } = require('../site.model');

// New sites get this account from account_migrations_data.json; existing sites get it here.
// Runs before the payment method and account mapping migrations, which point at it.
const ACCOUNT = {
  accountNumber: '2-40008',
  name: 'Deposit Monthly Unit',
  type: 'Kewajiban Lancar Lainnya',
  desc: 'Kewajiban Lancar Lainnya',
  categoryID: 'KLL',
  parentAccountNumber: '2-40000',
};

const createAccount = async (site, category) => {
  const head = await Account.findOne({ accountNumber: ACCOUNT.parentAccountNumber, site: site._id });
  const account = await Account.create({
    site: site._id,
    accountNumber: ACCOUNT.accountNumber,
    name: ACCOUNT.name,
    type: ACCOUNT.type,
    desc: ACCOUNT.desc,
    category: category ? category._id : undefined,
    headAccount: head ? head._id : undefined,
    level: 'sub',
    isLocked: false,
    isAllUser: true,
    isBankAndCash: false,
  });

  if (head) {
    await Account.updateOne({ _id: head._id }, { $addToSet: { subAccount: account._id } });
  }
  console.log(`  Created ${ACCOUNT.accountNumber} ${ACCOUNT.name} (site: ${site.name})`);
};

const migrate = async () => {
  try {
    console.log('Start migration Deposit Monthly account...');
    const category = await CategoryAccount.findOne({ categoryID: ACCOUNT.categoryID });
    const sites = await Site.find();

    for (const site of sites) {
      const existing = await Account.findOne({ accountNumber: ACCOUNT.accountNumber, site: site._id });
      if (existing && existing.name !== ACCOUNT.name) {
        console.warn(
          `  ${ACCOUNT.accountNumber} already exists as "${existing.name}" (site: ${site.name}); check the customer_deposit mapping`
        );
      }
      if (!existing) {
        await createAccount(site, category);
      }
    }

    console.log('End migration Deposit Monthly account');
  } catch (e) {
    console.error('Error migrating Deposit Monthly account:', e);
  }
};

module.exports = { migrate };
