const bankStatement = require('../bank-statement');
const journal = require('../journal');

const getDateOnly = (dateString) => {
  const date = new Date(dateString);
  return date.toISOString().split('T')[0];
};

module.exports.getReconciliation = async (param, filter, options) => {
  const getTransaction = (await journal.service.getJournalTransactionByAccount(filter, options)).results || [];
  const resultTransactions = getTransaction.map(({ id, transactionDate, transactionNumber, credit, debit }) => ({
    id,
    transactionDate,
    transactionNumber,
    credit,
    debit,
  }));

  const getBankStatement = (await bankStatement.service.getBankStatement(...param)).results;
  const resultBankStatements = getBankStatement.map(({ id, transactionDate, transactionName, credit, debit }) => ({
    id,
    transactionDate,
    transactionName,
    credit,
    debit,
  }));

  const journalTransaction = resultTransactions.map((journal) => {
    const isReconable = resultBankStatements.some(
      (bank) =>
        getDateOnly(journal.transactionDate) === getDateOnly(bank.transactionDate) &&
        journal.credit === bank.debit &&
        journal.debit === bank.credit
    );

    return { ...journal, reconable: isReconable };
  });

  const data = {
    bankStatementData: resultBankStatements,
    journalTransaction: journalTransaction,
  };

  return data;
};

module.exports.reconcile = async (journalTransactionId, bankStatementId) => {
  const journalF = await journal.service.findJournalTransactionById(journalTransactionId);
  const bankStatementF = await bankStatement.service.findBankStatementById(bankStatementId);

  bankStatementF.reconciled = true;
  bankStatementF.journalTransaction = journalF.id;
  await bankStatementF.save();

  return bankStatementF;
};
