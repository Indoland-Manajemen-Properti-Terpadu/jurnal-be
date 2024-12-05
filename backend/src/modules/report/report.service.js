/* eslint-disable no-unused-expressions */
/* eslint-disable no-console */
/* eslint-disable array-callback-return */
const journal = require('../journal');
const account = require('../account');
const categoryAccount = require('../categoryAccount');
const { idMap } = require('../../utils/arrayMap');

const { Account } = account.model;
const { CategoryAccount } = categoryAccount.model;

module.exports.getReportJournalEntry = async (filter) => {
  const data = await journal.service.getJournalTransaction(filter);

  return data;
};

module.exports.splitTheAccount = async () => {};

module.exports.getReportBalance = async (filter1, filter2, req) => {
  const initCash = await account.service.getDraftCashAccount(filter1);
  const journalEntry = await journal.service.getJournalTransaction(filter2);
  const accounts = await account.service.getAccounts(filter1, req);

  if (initCash) {
    const result = initCash.accounts.reduce((acc, item) => {
      // console.log(item)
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
        id: item.account.id,
        type: item.account.type,
        name: item.account.name,
        accountNumber: item.account.accountNumber,
        amount: this.findJournalTransaction(journalEntry, item.debit ? item.debit : item.credit, item.account.id).amount,
      });

      categoryGroup.total_amount = categoryGroup.account.reduce((total, account) => total + account.amount, 0);

      return acc;
    }, []);

    return result;
  }

  const result = accounts.results.reduce((acc, item) => {
    const categoryName = item.category.name;

    // Find if the category already exists in the result
    let categoryGroup = acc.find((group) => group.category === categoryName);

    // If not, create a new category group
    if (!categoryGroup) {
      categoryGroup = { category: categoryName, account: [] };
      acc.push(categoryGroup);
    }

    // Add the account to the category group
    categoryGroup.account.push({
      id: item.id,
      type: item.type,
      name: item.name,
      accountNumber: item.accountNumber,
      amount: item.amount,
    });

    const typeSums = accounts.results.reduce((acc, account) => {
      acc[account.type] = (acc[account.type] || 0) + account.amount;
      return acc;
    }, {});

    categoryGroup.total_amount = typeSums[item.type];

    return acc;
  }, []);

  return result;
};

module.exports.findJournalTransaction = (transactions, amount, accountId) => {
  const transactionDetail = transactions.flatMap((item) => item.transactionDetail);
  const foundAccount = transactionDetail.filter((detail) => detail.account.id === accountId);

  foundAccount.map((acc) => {
    console.log(`name : ${acc.account.name} ,credit : ${acc.credit}, Debit : ${acc.debit}, ${amount}`);
    acc.credit ? (amount -= acc.credit) : (amount += acc.debit);
  });

  return { amount };
};

module.exports.getIncomeStatement = async (filter) => {
  const categories = await CategoryAccount.find({
    categoryID: {
      $in: ['OI', 'CAOI', 'CGS', 'OPE', 'CAOPE', 'NOPE', 'NOI'],
    },
  });
  const accounts = (
    await Account.find({
      site: filter.site,
      category: {
        $in: categories.map(idMap),
      },
    })
  ).map((e) => ({
    ...pick(e, ['id', 'accountNumber', 'name', 'category', 'credit', 'debit']),
  }));

  const [accountsOI, accountsCGS, accountsOPE, accountsNOPE, accountsNOI] = [
    accounts.filter((acc) => ['OI', 'CAOI'].includes(acc.category.categoryID)),
    accounts.filter((acc) => ['CGS'].includes(acc.category.categoryID)),
    accounts.filter((acc) => ['OPE', 'CAOPE'].includes(acc.category.categoryID)),
    accounts.filter((acc) => ['NOPE'].includes(acc.category.categoryID)),
    accounts.filter((acc) => ['NOI'].includes(acc.category.categoryID)),
  ];

  return accountsOI;
};
