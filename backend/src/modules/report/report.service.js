const journal = require('../journal');
const account = require('../account');
const categoryAccount = require('../categoryAccount');
const { idMap } = require('../../utils/arrayMap');
const { pick } = require('lodash');

const { Account } = account.model;
const { CategoryAccount } = categoryAccount.model;

module.exports.getReportJournalEntry = async (filter, options) => {
  const data = await journal.service.getJournalTransaction(filter, options);

  return data;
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
