const { idOf, isHeadAccount } = require('../account/account.hierarchy');

const PAYMENT_ACCOUNT_RULES = {
  defaultAccount: { label: 'Akun Kas & Bank Default', categories: ['KB'] },
  feeAccount: { label: 'Akun Beban Biaya Admin', categories: ['BOP', 'BLN'] },
};

/** A zero fee releases its optional account; preserve stored fee on partial updates. */
const normalizePaymentAccounts = (payload, current = {}) => ({
  ...payload,
  ...(payload.defaultAccount === '' ? { defaultAccount: null } : {}),
  ...(payload.feeAccount === '' ? { feeAccount: null } : {}),
  ...((payload.adminFee === undefined ? current.adminFee || 0 : payload.adminFee) === 0 ? { feeAccount: null } : {}),
});

/** Validate supplied references against site, lifecycle and category without mongoose. */
const paymentAccountErrors = (payload, accounts, site, method = payload) => {
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  return Object.entries(PAYMENT_ACCOUNT_RULES).reduce((errors, [field, rule]) => {
    if (!payload[field]) return errors;
    const account = byId.get(idOf(payload[field]));
    // Seeded Proapps deposit settlement debits a customer liability instead of receiving cash.
    const categories = field === 'defaultAccount' && method.external_id === 'proapps-deposit' ? ['KLL'] : rule.categories;
    if (!account || account.deleted || idOf(account.site) !== idOf(site)) {
      errors.push(`${rule.label} tidak ditemukan pada site ini`);
    } else if (account.isArchived || isHeadAccount(account)) {
      errors.push(`${rule.label} harus akun aktif yang dapat diposting, bukan akun induk atau diarsipkan`);
    } else if (!categories.includes(account.category && account.category.categoryID)) {
      errors.push(`${rule.label} harus berkategori ${categories.join(' / ')}`);
    }
    return errors;
  }, []);
};

module.exports = { PAYMENT_ACCOUNT_RULES, normalizePaymentAccounts, paymentAccountErrors };
