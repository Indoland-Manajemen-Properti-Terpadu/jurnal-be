const { ASSET_ACCOUNT_CATEGORIES } = require('./asset.constant');

/**
 * Pure rules for the accounts and dates of an asset (no mongoose, so they can be unit tested).
 * Each account field of an asset must come from the category its role needs: the same rule the account
 * dropdowns of the asset form use (`ASSET_ACCOUNT_CATEGORIES`).
 */
const ACCOUNT_ROLES = {
  assetAccount: { type: 'fixed_asset', label: 'Akun aset', category: 'Aktiva Tetap' },
  accumDeprAccount: {
    type: 'accumulated_depreciation',
    label: 'Akun akumulasi penyusutan',
    category: 'Depresiasi & Amortisasi',
  },
  deprExpenseAccount: { type: 'depreciation_expense', label: 'Akun beban penyusutan', category: 'Beban' },
};

/**
 * @param {Object} accounts - field -> account ({ accountNumber, name, category: { categoryID } }) or a missing one
 * @returns {Array<{field: string, message: string}>} one entry per account of the wrong category
 */
const accountTypeIssues = (accounts) =>
  Object.entries(ACCOUNT_ROLES).flatMap(([field, role]) => {
    const account = accounts[field];
    if (!account) return [];
    const categoryId = account.category && account.category.categoryID;
    if (ASSET_ACCOUNT_CATEGORIES[role.type].includes(categoryId)) return [];
    return [
      {
        field,
        message: `${role.label} harus akun kategori ${role.category}, bukan ${account.accountNumber} - ${account.name}`,
      },
    ];
  });

/** The problem with the depreciation start date, or null: depreciation cannot start before the asset was bought. */
const startDateProblem = (startDate, acquisitionDate) => {
  if (!startDate || !acquisitionDate) return null;
  const day = (value) => new Date(value).toISOString().slice(0, 10);
  return day(startDate) < day(acquisitionDate) ? 'Tanggal mulai disusutkan tidak boleh sebelum tanggal perolehan' : null;
};

module.exports = { ACCOUNT_ROLES, accountTypeIssues, startDateProblem };
