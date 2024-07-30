const { GeneralLedgerAccount } = require("../models");

const createGLAccount = async (data) => {
  const createGLAccount = await GeneralLedgerAccount.create(data.body);
  return createGLAccount;
};

module.exports = {
  createGLAccount
}
