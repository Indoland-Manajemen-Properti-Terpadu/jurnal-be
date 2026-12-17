const { isHeadAccount, getNormalBalance, NORMAL_BALANCE } = require('../account/account.hierarchy');
const calc = require('./pettyCash.calc');

/** Uang muka is a debit current asset, kept separate from cash and expense accounts. */
const isAdvanceAccount = (account) =>
  !!account &&
  !account.deleted &&
  !account.isArchived &&
  !account.isContra &&
  !account.isBankAndCash &&
  !isHeadAccount(account) &&
  !!account.category &&
  ['AR', 'ALL'].includes(account.category.categoryID) &&
  getNormalBalance(account) === NORMAL_BALANCE.DEBIT;

/** Signed return: positive = cash returned; negative = extra cash paid. */
const cashSettlementLines = ({ advanceAccount, fundAccount, delta }) => {
  if (!delta) return [];
  const amount = Math.abs(delta);
  return delta > 0
    ? [
        { account: fundAccount, debit: amount },
        { account: advanceAccount, credit: amount },
      ]
    : [
        { account: advanceAccount, debit: amount },
        { account: fundAccount, credit: amount },
      ];
};

/** Expected cash GL: only posted advances/vouchers reduce the fund before reimbursement. */
const expectedFundGl = ({ pagu, postedAdvanceAmount = 0, postedVoucherAmount = 0, pendingPocketAdjustment = 0 }) =>
  calc.round2(pagu - postedAdvanceAmount - postedVoucherAmount - pendingPocketAdjustment);

/** Only an open, unposted legacy advance can acquire an opening advance balance. */
const legacyAdvanceBalance = (advance) => {
  if (
    !['DISBURSED', 'SETTLEMENT_SUBMITTED', 'CUSTODIAN_VERIFIED'].includes(advance.status) ||
    advance.disbursementJournal ||
    advance.settlementJournal ||
    advance.voucher
  )
    return null;
  const amount = Number(advance.amount);
  const returned = Number(advance.cashSettledNet || 0);
  if (!Number.isFinite(amount) || !Number.isFinite(returned)) return null;
  const outstanding = calc.round2(amount - returned);
  return outstanding > 0 ? outstanding : null;
};

module.exports = { isAdvanceAccount, cashSettlementLines, expectedFundGl, legacyAdvanceBalance };
