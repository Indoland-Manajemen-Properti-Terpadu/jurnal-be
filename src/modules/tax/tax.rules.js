/**
 * Which accounts a tax may post to. Pure (no mongoose) so it can be unit tested.
 *
 * Hard rule: a tax never posts to cash/bank, equity, revenue or accumulated depreciation. Posting PPN there
 * silently breaks the balance sheet and the VAT report.
 *
 * Not a hard rule: sales tax = liability and purchase tax = asset is the usual setup (PPN Keluaran / PPN Masukan),
 * but non-creditable VAT is booked as an expense or capitalised into inventory / fixed assets, and withholding
 * taxes (PPh 23, PPh 4(2)) flip the side. Those categories are only suggested, for the form dropdown.
 */

const TAX_ACCOUNT_FIELDS = ['salesAccount', 'purchaseAccount'];

const FORBIDDEN_TAX_ACCOUNT_CATEGORIES = {
  KB: 'Kas & Bank',
  EKU: 'Ekuitas',
  PDP: 'Pendapatan',
  PLN: 'Pendapatan Lainnya',
  DA: 'Depresiasi & Amortisasi',
};

const SUGGESTED_TAX_ACCOUNT_CATEGORIES = {
  salesAccount: ['KLL', 'AP'],
  purchaseAccount: ['ALL', 'ALN'],
  withholdingPurchaseAccount: ['AP'],
};

/**
 * `type` values of GET /v1/accounts/simple for the tax form dropdowns, mapped to the tax field they fill.
 * They return every account a tax may use; `isSuggested` marks the usual categories for that field.
 */
const TAX_ACCOUNT_TYPES = {
  tax_sales: 'salesAccount',
  tax_purchase: 'purchaseAccount',
  tax_withholding_purchase: 'withholdingPurchaseAccount',
};

/**
 * Whether the category is the usual one for the tax field of a dropdown type.
 * @param {string} type key of TAX_ACCOUNT_TYPES
 * @param {string} categoryID
 * @returns {boolean}
 */
const isSuggestedTaxCategory = (type, categoryID) => {
  const field = TAX_ACCOUNT_TYPES[type];
  return Boolean(field && SUGGESTED_TAX_ACCOUNT_CATEGORIES[field].includes(categoryID));
};

const idOf = (value) => {
  if (!value) return null;
  return String(value._id || value.id || value);
};

const categoryIdOf = (account) => (account && account.category && account.category.categoryID) || null;

/**
 * Account ids of the payload that are new compared with the stored tax. An unchanged account is not checked again,
 * so a tax saved before this rule existed can still be renamed.
 * @param {Object} payload
 * @param {Object} [current] stored tax
 * @returns {string[]}
 */
const changedTaxAccountIds = (payload, current = null) => {
  const ids = TAX_ACCOUNT_FIELDS.filter((field) => payload && payload[field] !== undefined)
    .map((field) => ({ next: idOf(payload[field]), prev: current ? idOf(current[field]) : null }))
    .filter(({ next, prev }) => next && next !== prev)
    .map(({ next }) => next);
  return [...new Set(ids)];
};

/**
 * Accounts that a tax must not use.
 * @param {Array<Object>} accounts accounts with `category.categoryID`
 * @returns {Array<Object>}
 */
const findForbiddenTaxAccounts = (accounts) =>
  (accounts || []).filter((account) =>
    Object.prototype.hasOwnProperty.call(FORBIDDEN_TAX_ACCOUNT_CATEGORIES, categoryIdOf(account))
  );

/**
 * Error message for the forbidden accounts, or null when there is none.
 * @param {Array<Object>} accounts
 * @returns {string|null}
 */
const forbiddenTaxAccountMessage = (accounts) => {
  const forbidden = findForbiddenTaxAccounts(accounts);
  if (forbidden.length === 0) return null;
  const label = forbidden
    .map((a) => `${a.accountNumber} - ${a.name} (${FORBIDDEN_TAX_ACCOUNT_CATEGORIES[categoryIdOf(a)]})`)
    .join(', ');
  return `Akun pajak tidak boleh berkategori Kas & Bank, Ekuitas, Pendapatan, atau Depresiasi & Amortisasi: ${label}. Gunakan akun hutang pajak (PPN Keluaran), pajak dibayar di muka (PPN Masukan), atau beban untuk PPN yang tidak dapat dikreditkan.`;
};

module.exports = {
  TAX_ACCOUNT_FIELDS,
  FORBIDDEN_TAX_ACCOUNT_CATEGORIES,
  SUGGESTED_TAX_ACCOUNT_CATEGORIES,
  TAX_ACCOUNT_TYPES,
  isSuggestedTaxCategory,
  changedTaxAccountIds,
  findForbiddenTaxAccounts,
  forbiddenTaxAccountMessage,
};
