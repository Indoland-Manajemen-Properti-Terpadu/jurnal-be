/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');

const dataCategoryAccount = [
  { categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
  { categoryID: 'AR', name: 'Akun Piutang', isDebit: true },
  { categoryID: 'PSD', name: 'Persediaan', isDebit: true },
  { categoryID: 'ALL', name: 'Aktiva Lancar Lainnya', isDebit: true },
  { categoryID: 'AT', name: 'Aktiva Tetap', isDebit: true },
  { categoryID: 'DA', name: 'Depresiasi & Amortisasi', isDebit: false },
  { categoryID: 'ALN', name: 'Aktiva Lainnya', isDebit: true },
  { categoryID: 'AP', name: 'Akun Hutang', isDebit: false },
  { categoryID: 'KLL', name: 'Kewajiban Lancar Lainnya', isDebit: false },
  { categoryID: 'KJP', name: 'Kewajiban Jangka Panjang', isDebit: false },
  { categoryID: 'EKU', name: 'Ekuitas', isDebit: false },
  { categoryID: 'PDP', name: 'Pendapatan', isDebit: false },
  { categoryID: 'HPP', name: 'Harga Pokok Penjualan', isDebit: true },
  { categoryID: 'BOP', name: 'Beban', isDebit: true },
  { categoryID: 'PLN', name: 'Pendapatan Lainnya', isDebit: false },
  { categoryID: 'BLN', name: 'Beban Lainnya', isDebit: true },
];

// Old category ids -> current ids. Order matters: AP (old receivable) must be renamed to AR before AH becomes AP.
const LEGACY_CATEGORY_RENAMES = [
  { from: 'AP', to: 'AR' },
  { from: 'AH', to: 'AP' },
  { from: 'PEN', to: 'PDP' },
  { from: 'BEB', to: 'BOP' },
];

/**
 * Rename category ids of an existing database in place (by document, so accounts keep pointing to the right category).
 * Must run before the upsert below: otherwise the old receivable category `AP` would be overwritten with the
 * payable data. Legacy state is detected by the old payable id `AH`; once renamed this does nothing.
 */
const renameLegacyCategoryIds = async () => {
  const legacyPayable = await CategoryAccount.findOne({ categoryID: 'AH' });
  // AP is only a legacy id (receivable) while AH still exists; afterwards AP is the payable category
  const renames = LEGACY_CATEGORY_RENAMES.filter((r) => legacyPayable || (r.from !== 'AP' && r.from !== 'AH'));
  for (const { from, to } of renames) {
    const result = await CategoryAccount.updateOne({ categoryID: from }, { categoryID: to });
    if (config.migration.log && result.nModified) console.log(`  Rename category id ${from} -> ${to}`);
  }
};

const migrate = async () => {
  try {
    await renameLegacyCategoryIds();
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

module.exports = { migrate, renameLegacyCategoryIds, LEGACY_CATEGORY_RENAMES };
