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

module.exports = { isAdvanceAccount, cashSettlementLines, expectedFundGl };
