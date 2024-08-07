const httpStatus = require('http-status');
const { GeneralLedger, GeneralLedgerAccount } = require('../models');
const ApiError = require('../utils/ApiError');
const { idMap } = require('../utils/arrayMap');
const generalLedgerAccountService = require('./generalLedgerAccount.service');

const getJournals = async (filter) => {
  const journals = await GeneralLedger.where(filter);

  return journals;
};

const countJournals = async (filter) => {
  const journals = await GeneralLedger.countDocuments({ site: filter });

  return journals;
};

const createGL = async (data) => {
  if (data.body.noTransaction && (await GeneralLedger.isNoTransactionExist(data.body.noTransaction))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'No transaction already registered!');
  }

  const createGLAccount = await GeneralLedgerAccount.create(data.body.accounts);
  const accountIds = await createGLAccount.map(idMap);

  data.body = { ...data.body, generalLedgerAccount: accountIds };
  data.body.noTransaction =
    'Journal Entry #' + (data.body.noTransaction ? data.body.noTransaction : (await countJournals(data.site.id)) + 1);

  const createGL = await GeneralLedger.create(data.body);
  createGL.user = data.user.id;
  createGL.site = data.site.id;
  createGL.save();

  return createGL;
};

const getGeneralLedger = async (Ids) => {
  let generalLedgerData = [];
  const generalLedger = await GeneralLedger.find({ generalLedgerAccount: { $in: Ids } });
  Promise.all(generalLedger.map((gl) => {
    console.log(gl)
    let data = {
      id: gl.id,
      noTransaction: gl.noTransaction,
      transactionDate: gl.transactionDate,
      totalDebit: gl.totalDebit,
      totalCredit: gl.totalCredit,
    }
    generalLedgerData.push(data)
  }));
  // console.log(generalLedgerData);
  return generalLedgerData;
};

module.exports = {
  getJournals,
  createGL,
  getGeneralLedger,
};
