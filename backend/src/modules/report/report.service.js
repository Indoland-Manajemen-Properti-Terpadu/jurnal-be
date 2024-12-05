const journal = require('../journal');
const account = require('../account');

module.exports.getReportJournalEntry = async (filter) => {
  const data = await journal.service.getJournalTransaction(filter);

  return data;
};

module.exports.getReportBalance = async (filter1, filter2) => {
  const initCash = await account.service.getDraftCashAccount(filter1);
  const journalEntry = await journal.service.getJournalTransaction(filter2);

  if (initCash) {
    const result = initCash.accounts.reduce((acc, item) => {
      const categoryName = item.account.category.name;

      // Find if the category already exists in the result
      let categoryGroup = acc.find((group) => group.category === categoryName);

      // If not, create a new category group
      if (!categoryGroup) {
        categoryGroup = { category: categoryName, account: [] };
        acc.push(categoryGroup);
      }

      // Add the account to the category group
      categoryGroup.account.push({
        type: item.account.type,
        name: item.account.name,
        accountNumber: item.account.accountNumber,
        amount: this.findJournalTransaction(journalEntry, item.account.amount, item.account.id).amount,
      });

      categoryGroup.total_amount = categoryGroup.account.reduce((total, account) => total + account.amount, 0);

      return acc;
    }, []);

    return result;
  }
};

module.exports.findJournalTransaction = (transactions, amount, accountId) => {
  const transactionDetail = transactions.flatMap((item) => item.transactionDetail);

  const foundAccount = transactionDetail.filter((detail) => detail.account.id === accountId);

  foundAccount.map((acc) => {
    acc.credit ? (amount -= acc.credit) : (amount += acc.debit);
  });

  return { amount };
};
