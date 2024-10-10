const config = require('../../config/config');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');

const dataCategoryAccount = [
  {
    categoryID: 'CA',
    name: 'Current Assets',
  },
  {
    categoryID: 'NCA',
    name: 'Non-Current Assets',
  },
  {
    categoryID: 'CL',
    name: 'Current Liabilities',
  },
  {
    categoryID: 'NCL',
    name: 'Non-Current Liabilities',
  },
  {
    categoryID: 'OWE',
    name: 'Owners Equity',
  },
  {
    categoryID: 'D',
    name: 'Dividen',
  },
  {
    categoryID: 'SR',
    name: 'Sales Revenue',
  },
  {
    categoryID: 'OR',
    name: 'Other Revenue',
  },
  {
    categoryID: 'OPE',
    name: 'Operating Expenses',
  },
  {
    categoryID: 'NOPE',
    name: 'Non-Operating Expenses',
  },
  {
    categoryID: 'COA',
    name: 'Contra Account',
  }
];

const migrate = async () => {
  console.log('Start migration category account');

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
