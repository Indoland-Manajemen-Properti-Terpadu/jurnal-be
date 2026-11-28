const UNBILLED_PAYABLE_KEY = 'purchase_unbilled_payable';

const accountReferenceId = (account) => {
  if (!account) return '';
  return String(account._id || account);
};

/** An existing unbilled-payable mapping must keep its account while accruals remain open. */
const isUnbilledPayableAccountChange = (mapping, nextAccountId) =>
  mapping.key === UNBILLED_PAYABLE_KEY &&
  Boolean(accountReferenceId(mapping.account)) &&
  accountReferenceId(mapping.account) !== accountReferenceId(nextAccountId);

module.exports = { UNBILLED_PAYABLE_KEY, isUnbilledPayableAccountChange };
