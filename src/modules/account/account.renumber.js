/**
 * Renumbering of the 2-xxxxx (kewajiban) accounts: "Biaya YMH Dibayar" moved from 2-4 to 2-1 and the groups
 * 2-1, 2-2, 2-3 moved to 2-2, 2-3, 2-4. Pure (no mongoose) so it can be unit tested.
 */
const GROUP_MAP = { 1: 2, 2: 3, 3: 4, 4: 1 };

/**
 * @param {string} accountNumber
 * @returns {string} the new number, or the same number when it is not in a moved group
 */
const renumberLiabilityAccount = (accountNumber) => {
  const match = /^2-([1-4])(\d{4})$/.exec(String(accountNumber || '').trim());
  if (!match) return accountNumber;
  return `2-${GROUP_MAP[match[1]]}${match[2]}`;
};

module.exports = { GROUP_MAP, renumberLiabilityAccount };
