/**
 * Contact validation rules. Pure (no mongoose) so they can be unit tested.
 * Category ids are `CategoryAccount.categoryID` (see category_account.migration.js).
 */
const { DEFAULT_PAYMENT_TERM_DAYS } = require('./contact.constant');

const CONTACT_ACCOUNT_RULES = [
  { key: 'arAccount', field: 'AR Account Code', label: 'Akun piutang', categories: ['AR'], categoryName: 'Akun Piutang' },
  { key: 'apAccount', field: 'AP Account Code', label: 'Akun hutang', categories: ['AP'], categoryName: 'Akun Hutang' },
];

const KTP_NUMBER_PATTERN = /^\d{16}$/;
const NPWP_PATTERN = /^\d{15,16}$/;
const NPWP_ERROR = 'NPWP harus 15 atau 16 digit angka.';

/** Error of one import row; `field` is the template column the problem is in. */
class ContactRowError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const idOf = (value) => (value ? String(value._id || value.id || value) : null);

const normalizeKey = (value) =>
  String(value === null || value === undefined ? '' : value)
    .trim()
    .toLowerCase();

/**
 * Account fields of a mapping that have to be checked: only fields that are set and differ from the stored contact,
 * so editing a contact that still holds an account saved before this rule is not blocked.
 * @param {Object} [mappingAccount] payload `mappingAccount`
 * @param {Object} [existingMappingAccount] stored `mappingAccount`
 * @returns {Array<{key: string, field: string, label: string, categories: string[], accountId: string}>}
 */
const getAccountsToCheck = (mappingAccount, existingMappingAccount) => {
  if (!mappingAccount) return [];
  return CONTACT_ACCOUNT_RULES.reduce((result, rule) => {
    const accountId = idOf(mappingAccount[rule.key]);
    if (!accountId) return result;
    if (existingMappingAccount && idOf(existingMappingAccount[rule.key]) === accountId) return result;
    result.push({ ...rule, accountId });
    return result;
  }, []);
};

/**
 * Error message when an account does not belong to the category its field needs, null when it does.
 * @param {Object} rule an entry of CONTACT_ACCOUNT_RULES
 * @param {Object} account account with `accountNumber`, `name` and `category.categoryID`
 * @returns {string|null}
 */
const getAccountCategoryError = (rule, account) => {
  const categoryId = account && account.category && account.category.categoryID;
  if (rule.categories.includes(categoryId)) return null;
  const categoryName = (account && account.category && account.category.name) || 'tanpa kategori';
  return `${rule.label} ${account.accountNumber} - ${account.name} berkategori ${categoryName}, harus ${rule.categoryName}`;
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
    const error = getAccountCategoryError(check, account);
    if (error) errors.push(error);
    return errors;
  }, []);
};

/**
 * Identity number as text. Excel stores a typed NIK as a number, which is turned back into its digits here.
 * @param {*} value
 * @returns {string}
 */
const normalizeIdentityNumber = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value);
  if (typeof value === 'object' && value.text !== undefined) return String(value.text).trim();
  return String(value).trim();
};

/**
 * Error message for an invalid identity, null when valid. A KTP number (NIK) must be 16 digits.
 * @param {{type?: string, number?: string}} [identity]
 * @returns {string|null}
 */
const getIdentityError = (identity) => {
  if (!identity) return null;
  const number = normalizeIdentityNumber(identity.number);
  if (!number) return null;
  if (normalizeKey(identity.type) === 'ktp' && !KTP_NUMBER_PATTERN.test(number)) {
    return `NIK KTP harus 16 digit angka (diisi "${number}")`;
  }
  return null;
};

/**
 * Error message for an invalid NPWP, null when empty or valid. Same rule as the contact form: 15 (old) or 16 digits.
 * @param {*} npwp digits only; formatting is stripped by the caller (import) before this check
 * @returns {string|null}
 */
const getNpwpError = (npwp) => {
  const value = String(npwp ?? '').trim();
  if (!value) return null;
  return NPWP_PATTERN.test(value) ? null : NPWP_ERROR;
};

/** Keep only complete bank accounts; a blank form/import row means no account. */
const normalizeBankAccounts = (accounts = []) => {
  if (!Array.isArray(accounts)) throw new ContactRowError('Bank Name', 'Data rekening harus berupa daftar');
  return accounts.reduce((result, account, index) => {
    const bank = {
      bankName: String(account?.bankName ?? '').trim(),
      branch: String(account?.branch ?? '').trim(),
      accountHolder: String(account?.accountHolder ?? '').trim(),
      accountNumber: String(account?.accountNumber ?? '').trim(),
    };
    if (!Object.values(bank).some(Boolean)) return result;
    const required = [
      ['bankName', 'Bank Name', 'Nama bank'],
      ['accountNumber', 'Bank Account Number', 'Nomor rekening'],
      ['accountHolder', 'Bank Account Holder', 'Nama pemilik rekening'],
    ];
    const missing = required.find(([key]) => !bank[key]);
    if (missing) {
      throw new ContactRowError(missing[1], `Rekening ${index + 1}: ${missing[2]} wajib diisi`);
    }
    result.push(bank);
    return result;
  }, []);
};

/**
 * Days of a "Default Payment Term" cell: a payment term name of the site, or a number of days
 * ("45", 45, "45 hari") so an exported contact whose term has no master data can be imported again.
 * @param {*} value
 * @param {Array<{name: string, days: number}>} paymentTerms
 * @returns {number}
 */
const resolvePaymentTermDays = (value, paymentTerms = []) => {
  if (value === null || value === undefined || String(value).trim() === '') return DEFAULT_PAYMENT_TERM_DAYS;
  const term = paymentTerms.find((item) => normalizeKey(item.name) === normalizeKey(value));
  if (term) return term.days;
  const match = String(value)
    .trim()
    .match(/^(\d+)\s*(?:hari|days?)?$/i);
  if (match) return parseInt(match[1], 10);
  throw new ContactRowError(
    'Default Payment Term',
    `Default Payment Term "${value}" tidak ditemukan. Pilih dari daftar atau isi jumlah hari (contoh: 45)`
  );
};

/**
 * Display names that appear more than once in the given rows (case and surrounding spaces ignored).
 * @param {Array<{displayName: *, rowNumber: number}>} rows
 * @returns {Map<string, number[]>} normalized name -> row numbers, only names used by 2+ rows
 */
const findDuplicateDisplayNames = (rows) => {
  const byName = new Map();
  rows.forEach((row) => {
    const key = normalizeKey(row.displayName);
    if (!key) return;
    byName.set(key, [...(byName.get(key) || []), row.rowNumber]);
  });
  return new Map([...byName].filter(([, rowNumbers]) => rowNumbers.length > 1));
};

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Shared list/export conditions; pagination is deliberately handled by the list only. */
const buildContactFilter = (site, { search = '', contactType = '', archived = false } = {}) => {
  const filter = { site, deleted: archived === true ? { $in: [true, false] } : false };
  if (search.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [
      'displayName',
      'companyName',
      'contactNumber',
      'fullName.firstName',
      'fullName.lastName',
      'emails',
      'phones.mobile',
    ].map((field) => ({ [field]: pattern }));
  }
  const types = contactType
    .split(',')
    .map((type) => type.trim())
    .filter(Boolean);
  if (types.length) filter.contactType = { $in: types };
  return filter;
};

/** Mongo condition matching a display name exactly, ignoring case and surrounding spaces. */
const displayNameMatcher = (name) => new RegExp(`^\\s*${escapeRegex(String(name).trim())}\\s*$`, 'i');

module.exports = {
  CONTACT_ACCOUNT_RULES,
  ContactRowError,
  normalizeKey,
  getAccountsToCheck,
  getAccountCategoryError,
  findCategoryViolations,
  normalizeIdentityNumber,
  getIdentityError,
  NPWP_ERROR,
  getNpwpError,
  normalizeBankAccounts,
  resolvePaymentTermDays,
  findDuplicateDisplayNames,
  escapeRegex,
  buildContactFilter,
  displayNameMatcher,
};
