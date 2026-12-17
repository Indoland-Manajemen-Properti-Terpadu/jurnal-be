// The default chart of accounts ships with these petty cash accounts even when
// a site has not configured them as PettyCashFund records yet.
const DEFAULT_PETTY_CASH_ACCOUNT_NUMBERS = ['1-10001', '1-10002', '110001', '110002'];
const DEFAULT_CLEARING_ACCOUNT_NUMBERS = ['1-10099', '110099'];

/**
 * Build the query filter for petty cash accounts in simple account lookups.
 * Active fund accounts are excluded by id, while the bundled default petty cash
 * accounts are excluded by their stable COA numbers.
 *
 * @param {Object} options
 * @param {boolean} [options.includePettyCashAccount]
 * @param {Array<string|ObjectId>} [options.fundAccountIds]
 * @returns {Object}
 */
const pettyCashAccountFilter = ({ includePettyCashAccount = false, fundAccountIds = [] } = {}) => {
  if (includePettyCashAccount) return {};

  return {
    accountNumber: { $nin: DEFAULT_PETTY_CASH_ACCOUNT_NUMBERS },
    ...(fundAccountIds.length > 0 ? { _id: { $nin: fundAccountIds } } : {}),
  };
};

/**
 * The default clearing account stays excluded even if a cash-flow mapping overrides its role.
 *
 * @param {Object} account
 * @param {string} [role]
 * @returns {boolean}
 */
const isClearingAccount = (account, role) =>
  DEFAULT_CLEARING_ACCOUNT_NUMBERS.includes(String(account.accountNumber || '')) ||
  role === 'clearing' ||
  role === 'transit';

module.exports = {
  DEFAULT_PETTY_CASH_ACCOUNT_NUMBERS,
  DEFAULT_CLEARING_ACCOUNT_NUMBERS,
  pettyCashAccountFilter,
  isClearingAccount,
};
