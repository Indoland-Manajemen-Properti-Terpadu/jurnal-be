const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { Account } = require('../account/account.model'); // V1

module.exports.createAccount = async (body) => {
  const { subAccount } = body;
  if (subAccount) {
    const accountOf = await Account.findById(subAccount);
    if (accountOf) {
      const newAccount = new Account(body);
      if (accountOf.headAccount) {
        newAccount.headAccount = accountOf.headAccount;
      }
      newAccount.subAccount = undefined;
      accountOf.headAccount = newAccount.id;
      const [result] = await Promise.all([newAccount.save(), accountOf.save()]);
      return result;
    }
    throw new ApiError(httpStatus.BAD_REQUEST, 'Head account not found');
  } else {
    const createAccount = await Account.create(body);
    return createAccount;
  }
};
