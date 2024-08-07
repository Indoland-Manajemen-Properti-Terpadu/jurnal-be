const { GeneralLedgerAccount } = require("../models");

const createGLAccount = async (data) => {
  const createGLAccount = await GeneralLedgerAccount.create(data.body);
  return createGLAccount;
};

const getData = async (account) => {
  const getData = await GeneralLedgerAccount.find({ account });
  return getData
}

const getDataId = async (account) => {
  let accIds;
  const getDatas = await getData(account);
  accIds = getDatas.map((data) => data.id)
  return accIds
}

const debitFromAccount = async (account) => {
  return 0
}

module.exports = {
  createGLAccount,
  getDataId,
  debitFromAccount
}
