/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');

const dataCategoryAccount = [
  {
    categoryID: 'CA',
    name: 'Current Assets',
    isDebit: true,
  },
  // {
  //   categoryID: 'CACA',
  //   name: 'Contra Account : Current Assets',
  //   isDebit: false,
  // },
  {
    categoryID: 'OCA',
    name: 'Other Current Assets',
    isDebit: true,
  },
  {
    categoryID: 'FA',
    name: 'Fixed Assets',
    isDebit: true,
  },
  // {
  //   categoryID: 'CAFA',
  //   name: 'Contra Account : Fixed Assets',
  //   isDebit: false,
  // },
  {
    categoryID: 'IA',
    name: 'Intangible Assets',
    isDebit: true,
  },
  // {
  //   categoryID: 'CAIA',
  //   name: 'Contra Account: Intangible Assets',
  //   isDebit: false,
  // },
  {
    categoryID: 'LTI',
    name: 'Long-Term Investments',
    isDebit: true,
  },
  {
    categoryID: 'ONCA',
    name: 'Other Non-Current Assets',
    isDebit: true,
  },
  {
    categoryID: 'CL',
    name: 'Current Liabilities',
    isDebit: false,
  },
  // {
  //   categoryID: 'CACL',
  //   name: 'Contra Account: Current Liabilities',
  //   isDebit: true,
  // },
  {
    categoryID: 'NCL',
    name: 'Non-Current Liabilities',
    isDebit: false,
  },
  {
    categoryID: 'OWE',
    name: 'Owners Equity',
    isDebit: false,
  },
  // {
  //   categoryID: 'CAOWE',
  //   name: 'Contra Account: Owner’s Equity',
  //   isDebit: true,
  // },
  {
    categoryID: 'OI',
    name: 'Operating Income',
    isDebit: false,
  },
  // {
  //   categoryID: 'CAOI',
  //   name: 'Contra Account : Operating Income',
  //   isDebit: true,
  // },
  {
    categoryID: 'NOI',
    name: 'Non-Operating Income',
    isDebit: false,
  },
  {
    categoryID: 'OPE',
    name: 'Operating Expenses',
    isDebit: true,
  },
  // {
  //   categoryID: 'CAOPE',
  //   name: 'Contra Account : Operating Expenses',
  //   isDebit: false,
  // },
  {
    categoryID: 'NOPE',
    name: 'Non-Operating Expenses',
    isDebit: true,
  },
  {
    categoryID: 'CGS',
    name: 'Cost of Goods Sold',
    isDebit: true,
  },
];

const migrate = async () => {
  try {
    for (const dt of dataCategoryAccount) {
      const f = { categoryID: dt.categoryID };
      const eCA = await CategoryAccount.findOne(f);
      // ------------------------------------------------------------------
      if (eCA) {
        await CategoryAccount.updateOne(f, dt);
        if (config.migration.log) console.log('Update category account:', eCA.name);
      } else {
        const nCA = new CategoryAccount(dt);
        await nCA.save();
        if (config.migration.log) console.log('New category account:', nCA.name);
      }
    }
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `category account`:', e);
  }

  console.log('End migration category account');
};

module.exports = { migrate };
