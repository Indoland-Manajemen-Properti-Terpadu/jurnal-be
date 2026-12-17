/** Resolve the expense account only when a fee will be posted. */
const resolveAdminFeeAccount = async (adminFee, methodFeeAccount, getMappedAccount) => {
  if (adminFee <= 0) return null;
  if (methodFeeAccount) return methodFeeAccount;
  return getMappedAccount();
};

module.exports = { resolveAdminFeeAccount };
