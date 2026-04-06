/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');

const dataCategoryAccount = [
  { categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
  { categoryID: 'AP', name: 'Akun Piutang', isDebit: true },
  { categoryID: 'PSD', name: 'Persediaan', isDebit: true },
  { categoryID: 'ALL', name: 'Aktiva Lancar Lainnya', isDebit: true },
  { categoryID: 'AT', name: 'Aktiva Tetap', isDebit: true },
  { categoryID: 'DA', name: 'Depresiasi & Amortisasi', isDebit: false },
  { categoryID: 'ALN', name: 'Aktiva Lainnya', isDebit: true },
  { categoryID: 'AH', name: 'Akun Hutang', isDebit: false },
  { categoryID: 'KLL', name: 'Kewajiban Lancar Lainnya', isDebit: false },
  { categoryID: 'KJP', name: 'Kewajiban Jangka Panjang', isDebit: false },
  { categoryID: 'EKU', name: 'Ekuitas', isDebit: false },
  { categoryID: 'PEN', name: 'Pendapatan', isDebit: false },
  { categoryID: 'HPP', name: 'Harga Pokok Penjualan', isDebit: true },
  { categoryID: 'BEB', name: 'Beban', isDebit: true },
  { categoryID: 'PLN', name: 'Pendapatan Lainnya', isDebit: false },
  { categoryID: 'BLN', name: 'Beban Lainnya', isDebit: true },
];

const migrate = async () => {
  try {
    console.log('Start migration COA - Category Account ...');
    const categoryIdMap = {}; // categoryID -> ObjectId

    for (const category of dataCategoryAccount) {
      const filter = { categoryID: category.categoryID };
      const existing = await CategoryAccount.findOne(filter);

      if (existing) {
        await CategoryAccount.updateOne(filter, category);
        categoryIdMap[category.categoryID] = existing._id;
        if (config.migration.log) console.log('  Update category account:', category.name);
      } else {
        const newCat = new CategoryAccount(category);
        await newCat.save();
        categoryIdMap[category.categoryID] = newCat._id;
        if (config.migration.log) console.log('  New category account:', category.name);
      }
    }
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `category account`:', e);
  }

  console.log('End migration category account');
};

module.exports = { migrate };
