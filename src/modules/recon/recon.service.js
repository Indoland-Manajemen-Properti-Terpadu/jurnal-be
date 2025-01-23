const { pick } = require('lodash');
const bankStatement = require('../bank-statement');
const journal = require('../journal');
const moment = require('moment');

const {
  model: { JournalTransaction },
  modelDetail: { JournalTransactionDetail },
} = journal;

const getDateOnly = (dateString) => {
  const date = new Date(dateString);
  return date.toISOString().split('T')[0];
};

module.exports.getReconciliation = async (param, filter, options) => {
  const getBankStatement = (await bankStatement.service.getBankStatement(...param)).results;
  const bankStatementData = getBankStatement.map((e) =>
    pick(e, ['id', 'transactionDate', 'transactionName', 'credit', 'debit', 'reconciled'])
  );

  const getTransaction = (
    await JournalTransactionDetail.find(
      {
        site: filter.site,
        account: filter.transactionDetail.account,
        isOpeningBalance: false,
        deleted: false,
      }
      // options
    )
  ).map((e) => pick(e, ['id', 'transactionDate', 'description', 'credit', 'debit', 'reconciled']));

  const transaction = bankStatementData.map((e) => {
    const found = getTransaction.find(
      (f) =>
        moment(e.transactionDate).format('YYYY-MM-DD') === moment(f.transactionDate).format('YYYY-MM-DD') &&
        (e.debit || 0) === (f.debit || 0) &&
        (e.credit || 0) === (f.credit || 0)
    );
    return found;
  });

  return {
    bankStatementData,
    journalTransaction: transaction,
  };
};

module.exports.reconcile = async (journalTransactionId, bankStatementId) => {
  const journalF = await journal.service.findJournalTransactionById(journalTransactionId);
  const bankStatementF = await bankStatement.service.findBankStatementById(bankStatementId);

  bankStatementF.reconciled = true;
  bankStatementF.journalTransaction = journalF.id;
  await bankStatementF.save();

  return bankStatementF;
};
