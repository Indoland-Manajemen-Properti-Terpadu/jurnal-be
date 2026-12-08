/**
 * Account category rules for the account fields on a product. Pure (no mongoose) so it can be unit tested.
 * Category ids are `CategoryAccount.categoryID` (see category_account.migration.js).
 */
const PRODUCT_ACCOUNT_TYPES = { SALES: 'sales', PURCHASE: 'purchase', INVENTORY: 'inventory', RECEIVABLE: 'receivable' };

const PRODUCT_ACCOUNT_RULES = {
  [PRODUCT_ACCOUNT_TYPES.SALES]: {
    // buyingInfo/sellingInfo path of the field this rule guards
    field: 'sellingInfo.salesAccount',
    label: 'Akun penjualan',
    categories: ['PDP', 'PLN'], // Pendapatan, Pendapatan Lainnya
  },
  [PRODUCT_ACCOUNT_TYPES.PURCHASE]: {
    field: 'buyingInfo.purchaseAccount',
    label: 'Akun pembelian',
    categories: ['HPP', 'BOP', 'BLN'], // Harga Pokok Penjualan, Beban, Beban Lainnya
  },
  // the stock reconciliation compares stock value with the ledger of this account: a bank or an expense account here
  // never matches, so only an inventory account is accepted
  [PRODUCT_ACCOUNT_TYPES.INVENTORY]: {
    field: 'inventoryInfo.inventoryAccount',
    label: 'Akun persediaan',
    categories: ['PSD'], // Persediaan
  },
  [PRODUCT_ACCOUNT_TYPES.RECEIVABLE]: {
    field: 'sellingInfo.accountReceivable',
    label: 'Akun piutang',
    categories: ['AR'], // Akun Piutang
  },
};

const idOf = (value) => (value ? String(value._id || value.id || value) : null);

const getPath = (obj, path) => path.split('.').reduce((acc, key) => (acc ? acc[key] : undefined), obj);

/**
 * Account fields of a payload that have to be checked: only fields that are set and differ from the stored
 * product, so editing a product that still holds an account saved before this rule is not blocked.
 * @param {Object} payload
 * @param {Object} [existing] stored product (plain or document)
 * @returns {Array<{type: string, field: string, label: string, categories: string[], accountId: string}>}
 */
const getAccountsToCheck = (payload, existing) => {
  const result = [];
  Object.entries(PRODUCT_ACCOUNT_RULES).forEach(([type, rule]) => {
    const accountId = idOf(getPath(payload, rule.field));
    if (!accountId) return;
    if (existing && idOf(getPath(existing, rule.field)) === accountId) return;
    result.push({ type, ...rule, accountId });
  });
  return result;
};

/**
 * Compare accounts with the rule of the field they were chosen for.
 * @param {Array} checks result of getAccountsToCheck
 * @param {Array<Object>} accounts accounts with `_id|id` and `category.categoryID`
 * @returns {string[]} error messages, empty when everything is valid
 */
const findCategoryViolations = (checks, accounts) => {
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  return checks.reduce((errors, check) => {
    const account = byId.get(check.accountId);
    if (!account) {
      errors.push(`${check.label} tidak ditemukan`);
      return errors;
    }
    const categoryId = account.category && account.category.categoryID;
    if (!check.categories.includes(categoryId)) {
      errors.push(
        `${check.label} (${account.accountNumber} - ${account.name}) harus berkategori ${check.categories.join(' / ')}`
      );
    }
    return errors;
  }, []);
};

module.exports = {
  PRODUCT_ACCOUNT_TYPES,
  PRODUCT_ACCOUNT_RULES,
  getAccountsToCheck,
  findCategoryViolations,
};
