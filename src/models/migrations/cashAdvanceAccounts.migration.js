/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { Account } = require('../../modules/account/account.model');
const { AccountMapping } = require('../../modules/setting/setting.model');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');
const { Site } = require('../site.model');

const ACCOUNTS = [
  {
    key: 'operational_advance',
    accountNumber: '1-10410',
    name: 'Uang Muka Operasional',
    type: 'Aktiva Lancar Lainnya',
    desc: 'Aktiva Lancar Lainnya',
    categoryID: 'ALL',
    parentAccountNumber: '1-10400',
    group: 'other',
    isDebit: true,
  },
  {
    key: 'employee_payable',
    accountNumber: '2-20201',
    name: 'Hutang Karyawan',
    type: 'Akun Hutang',
    desc: 'Kewajiban Lancar',
    categoryID: 'AP',
    parentAccountNumber: '2-20000',
    group: 'ar_ap',
    isDebit: false,
  },
];

const idOf = (value) => (value && value._id ? value._id : value);

const ensureAccount = async (site, definition) => {
  const category = await CategoryAccount.findOne({ categoryID: definition.categoryID }).setOptions({
    autopopulate: false,
  });
  if (!category) {
    console.warn(`  Category ${definition.categoryID} is missing; ${definition.key} remains unmapped (site: ${site.name})`);
    return null;
  }

  const existing = await Account.findOne({ accountNumber: definition.accountNumber, site }).setOptions({
    autopopulate: false,
  });
  if (existing) {
    if (
      existing.name !== definition.name ||
      existing.isArchived ||
      existing.level === 'master' ||
      String(idOf(existing.category)) !== String(category._id)
    ) {
      console.warn(
        `  ${definition.accountNumber} already exists as an incompatible account (site: ${site.name}); ${definition.key} remains unmapped`
      );
      return null;
    }
    return existing;
  }

  let parent = await Account.findOne({ accountNumber: definition.parentAccountNumber, site }).setOptions({
    autopopulate: false,
  });
  // Local sites can still have the legacy chart numbering. Only fall back to a
  // unique master account in the expected category; never attach a payable to
  // an unrelated account that happens to use the preferred number.
  if (
    !parent ||
    parent.isArchived ||
    parent.level !== 'master' ||
    String(idOf(parent.category)) !== String(category._id)
  ) {
    const candidates = await Account.find({ site, category: category._id, level: 'master' }).setOptions({
      autopopulate: false,
    });
    if (candidates.length !== 1) {
      console.warn(
        `  No unique ${definition.categoryID} master account is available; ${definition.key} remains unmapped (site: ${site.name})`
      );
      return null;
    }
    [parent] = candidates;
  }

  const [account] = await Account.create([
    {
      site: site._id,
      accountNumber: definition.accountNumber,
      name: definition.name,
      type: definition.type,
      desc: definition.desc,
      category: category._id,
      headAccount: parent._id,
      level: 'sub',
      isLocked: false,
      isAllUser: true,
      isBankAndCash: false,
    },
  ]);
  await Account.updateOne({ _id: parent._id }, { $addToSet: { subAccount: account._id } });
  console.log(`  Created ${definition.accountNumber} ${definition.name} (site: ${site.name})`);
  return account;
};

const migrate = async () => {
  console.log('Start migration Cash Advance accounts...');
  const sites = await Site.find();
  for (const site of sites) {
    for (const definition of ACCOUNTS) {
      const account = await ensureAccount(site, definition);
      let mapping = await AccountMapping.findOne({ site: site._id, key: definition.key });
      if (!mapping) {
        mapping = await AccountMapping.create({
          site: site._id,
          key: definition.key,
          label: definition.name,
          group: definition.group,
          isDebit: definition.isDebit,
          account: account ? account._id : null,
        });
      } else {
        mapping.label = definition.name;
        mapping.group = definition.group;
        mapping.isDebit = definition.isDebit;
        if (!mapping.account && account) mapping.account = account._id;
        await mapping.save();
      }
    }
  }
  console.log('End migration Cash Advance accounts');
};

module.exports = { migrate, ACCOUNTS };
