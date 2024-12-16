/* eslint-disable no-unused-expressions */
/* eslint-disable no-console */
/* eslint-disable array-callback-return */
const moment = require('moment');
const journal = require('../journal');
const account = require('../account');
const categoryAccount = require('../categoryAccount');
const config = require('../config');
const { idMap } = require('../../utils/arrayMap');
const { pick, groupBy, sortBy } = require('lodash');
const { TAX_RATE } = require('../../constant/config');

const { Account } = account.model;
const { CategoryAccount } = categoryAccount.model;
const {
  model: { JournalTransaction },
  modelDetail: { JournalTransactionDetail },
} = journal;
const { getConfigSiteByName } = config.service;

module.exports.getReportJournalEntry = async (filter) => {
  const data = await journal.service.getJournalTransaction(filter);

  return data;
};

module.exports.splitTheAccount = async () => {};

module.exports.groupingAccountByCategory = async (filter1, req) => {
  const accounts = await account.service.getAccounts(filter1, req);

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
      isDebit: item.category.isDebit,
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

module.exports.getReportBalance = async (filter1, filter2, req) => {
  const initCash = await account.service.getDraftCashAccount(filter1);
  const journalEntry = await journal.service.getJournalTransaction(filter2);
  const excludedCategories = [
    'Operating Income',
    'Non-Operating Income',
    'Operating Expenses',
    'Non-Operating Expenses',
    'Cost of Goods Sold',
  ];

  if (initCash) {
    const result = initCash.accounts.reduce((acc, item) => {
      const categoryName = item.account.category.name;

      // Skip accounts with excluded categories
      if (excludedCategories.includes(categoryName)) {
        return acc;
      }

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
        amount: this.findJournalTransaction(journalEntry, item.account.id),
      });

      categoryGroup.total_amount = categoryGroup.account.reduce((total, account) => total + account.amount, 0);

      return acc;
    }, []);

    const liabilitiesVar = ['Liabilities', 'Non Liabilities'];
    const ownersEquityVar = ['Owners Equity'];

    const totalLiabilities = result
      .filter((item) => liabilitiesVar.includes(item.category))
      .reduce((sum, item) => sum + item.total_amount, 0);

    const totalOwnersEquity = result
      .filter((item) => ownersEquityVar.includes(item.category))
      .reduce((sum, item) => sum + item.total_amount, 0);

    const data = {
      total: {
        totalAssets: result.reduce((total, group) => total + group.total_amount, 0),
        totalLiabilities: totalLiabilities,
        totalOwnersEquity: totalOwnersEquity,
        totalLiabilitieAndOE: totalLiabilities + totalOwnersEquity,
      },
      data: result,
    };
    return data;
  }

  const result = await this.groupingAccountByCategory(filter1, req);

  return result;
};

module.exports.findJournalTransaction = (transactions, accountId) => {
  const transactionDetail = transactions.flatMap((item) => item.transactionDetail);
  const foundAccount = transactionDetail.filter((detail) => detail.account && detail.account.id === accountId);

  let amount = 0;

  foundAccount.map((acc) => {
    acc.credit ? (amount -= acc.credit) : (amount += acc.debit);
  });

  const safeAmount = isNaN(amount) ? 0 : amount;

  return safeAmount;
};

module.exports.getIncomeStatement = async (filter) => {
  const { fromDate, toDate, site } = filter;

  const taxRateConfig = await getConfigSiteByName(site, TAX_RATE.name);

  const categoryIDs = ['OI', 'CGS', 'OPE', 'NOPE', 'NOI'];
  const categories = await CategoryAccount.find({
    categoryID: {
      $in: categoryIDs,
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
    ...pick(e, ['id', 'accountNumber', 'name', 'category', 'isContra']),
  }));

  const jt0ids = (
    (await JournalTransaction.find({
      transactionNumber: 0,
      transactionDate: {
        $gte: moment(fromDate).startOf('day').toDate(),
        $lte: moment(toDate).endOf('day').toDate(),
      },
      site,
      deleted: false,
    })) || []
  ).reduce((a, b) => [...a, ...b.transactionDetail.map(idMap)], []);

  const jtd = await JournalTransactionDetail.find({
    _id: {
      $nin: jt0ids,
    },
    account: {
      $in: accounts.map(idMap),
    },
    transactionDate: {
      $gte: moment(fromDate).startOf('day').toDate(),
      $lte: moment(toDate).endOf('day').toDate(),
    },
    site,
    deleted: false,
  });

  const datas = groupBy(jtd, 'account.id');

  const accountGroupCategory = groupBy(accounts, 'category.id');

  const output = sortBy(
    categories.map((category) => ({
      ...category.toJSON(),
      accounts: accountGroupCategory[category.id].map((_account) => {
        const transaction = (datas[_account.id] || []).map((g) => pick(g, ['id', 'debit', 'credit', 'transactionDate']));
        const totalCredit = transaction.reduce((a, b) => a + b.credit || 0, 0);
        const totalDebit = transaction.reduce((a, b) => a + b.debit || 0, 0);

        let totalAmount = 0;

        if (category.isDebit) {
          totalAmount += _account.isContra ? totalCredit - totalDebit : totalDebit - totalCredit;
        } else {
          totalAmount += _account.isContra ? totalDebit - totalCredit : totalCredit - totalDebit;
        }

        return {
          ...pick(_account, ['name', 'accountNumber']),
          totalAmount,
        };
      }),
    })),
    (item) => categoryIDs.indexOf(item.categoryID)
  )
    .map((_cat) => ({ [_cat.categoryID]: pick(_cat, ['name', 'accounts']) }))
    .reduce((a, b) => ({ ...a, ...b }), {});

  // #region [totalOperatingIncome]
  const totalOperatingIncome = {
    isBold: true,
    name: 'Total Operating Income',
    totalAmount: output.OI.accounts.reduce((a, b) => a + b.totalAmount, 0),
  };
  output.OI.accounts.push(totalOperatingIncome);
  // #region

  // #region [totalCostOfGoodSold]
  const totalCostOfGoodSold = {
    isBold: true,
    name: 'Total Cost of Good Sold',
    totalAmount: output.CGS.accounts.reduce((a, b) => a + b.totalAmount, 0),
  };
  output.CGS.accounts.push(totalCostOfGoodSold);
  // #region

  // #region [grossProfit]
  const grossProfit = {
    isBold: true,
    name: 'Gross Profit',
    totalAmount: totalOperatingIncome.totalAmount - totalCostOfGoodSold.totalAmount,
  };
  output.CGS.accounts.push(grossProfit);
  // #region

  // #region [totalOperatingExpenses]
  const totalOperatingExpenses = {
    isBold: true,
    name: 'Total Operating Expenses',
    totalAmount: output.OPE.accounts.reduce((a, b) => a + b.totalAmount, 0),
  };
  output.OPE.accounts.push(totalOperatingExpenses);
  // #region

  // #region [operatingProfit]
  const operatingProfit = {
    isBold: true,
    name: 'Total Operating Profit',
    totalAmount: grossProfit.totalAmount - totalOperatingExpenses.totalAmount,
  };
  output.OPE.accounts.push(operatingProfit);
  // #region

  // #region [totalNonOperatingExpenses]
  const totalNonOperatingExpenses = {
    isBold: true,
    name: 'Total Non-Operating Expenses',
    totalAmount: output.NOPE.accounts.reduce((a, b) => a + b.totalAmount, 0),
  };
  output.NOPE.accounts.push(totalNonOperatingExpenses);
  // #region

  // #region [totalNonOperatingIncome]
  const totalNonOperatingIncome = {
    isBold: true,
    name: 'Total Non-Operating Income',
    totalAmount: output.NOI.accounts.reduce((a, b) => a + b.totalAmount, 0),
  };
  output.NOI.accounts.push(totalNonOperatingIncome);
  // #region

  // #region [totalNonOperatingExpenseIncome]
  const totalNonOperatingExpenseIncome = {
    isBold: true,
    name: 'Total Non-Operating Expenses & Income',
    totalAmount: totalNonOperatingExpenses.totalAmount + totalNonOperatingIncome.totalAmount,
  };
  output.NOI.accounts.push(totalNonOperatingExpenseIncome);
  // #region

  // #region [PNT]
  const profitBeforeTax = {
    name: 'Profit Before Tax',
    totalAmount: operatingProfit.totalAmount + totalNonOperatingIncome.totalAmount - totalNonOperatingExpenses.totalAmount,
  };
  const incomeTax = {
    name: 'Income Tax',
    totalAmount: (profitBeforeTax.totalAmount * parseFloat(taxRateConfig.value)) / 100,
  };
  output.PNT = {
    name: 'Profit & Tax',
    accounts: [
      profitBeforeTax,
      incomeTax,
      {
        isBold: true,
        name: 'Total Net Income',
        totalAmount: profitBeforeTax.totalAmount - incomeTax.totalAmount,
      },
    ],
  };
  // #region

  return output;
};

module.exports.getTrialBalanceReport = async (filter1, filter2, req) => {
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
      console.log(item);
      // Add the account to the category group
      categoryGroup.account.push({
        id: item.account.id,
        type: item.account.type,
        name: item.account.name,
        accountNumber: item.account.accountNumber,
        amount: this.findJournalTransaction(journalEntry, item.account.id),
        isDebit: item.account.category.isDebit,
        debit: item.account.debit,
        credit: item.account.credit,
      });

      categoryGroup.total_amount = categoryGroup.account.reduce((total, account) => total + account.amount, 0);

      return acc;
    }, []);

    const updatedResult = await Promise.all(
      result.map(async (category) => {
        const updatedAccounts = await Promise.all(
          category.account.map(async ({ amount, ...rest }) => {
            console.log(rest);
            const changeDebit = await journal.serviceDetail.sumJournalTransactionDetailByAccType(filter2, rest.id, 'debit');
            const changeCredit = await journal.serviceDetail.sumJournalTransactionDetailByAccType(
              filter2,
              rest.id,
              'credit'
            );

            return {
              ...rest,
              beginningBalance: {
                debit: (await account.service.getAccountById(rest.id)).debit,
                credit: (await account.service.getAccountById(rest.id)).credit,
              },
              changes: {
                debit: changeDebit ?? 0,
                credit: changeCredit ?? 0,
              },
              endingBalance: {
                debit: rest.isDebit ? rest.debit + changeDebit - changeCredit : 0,
                credit: !rest.isDebit ? rest.credit + changeCredit - changeDebit : 0,
              },
            };
          })
        );

        return {
          ...category,
          account: updatedAccounts,
        };
      })
    );

    const data_total = {
      totalDebitBeginningBalance: 0,
      totalCreditBeginningBalance: 0,
      totalDebitChanges: 0,
      total_credit_changes: 0,
      total_debit_ending_balance: 0,
      total_credit_ending_balance: 0,
    };

    updatedResult.forEach((category) => {
      category.account.forEach((account) => {
        data_total.totalDebitBeginningBalance += account.beginningBalance.debit;
        data_total.totalCreditBeginningBalance += account.beginningBalance.credit;
        data_total.totalDebitChanges += account.changes.debit;
        data_total.total_credit_changes += account.changes.credit;
        data_total.total_debit_ending_balance += account.endingBalance.debit;
        data_total.total_credit_ending_balance += account.endingBalance.credit;
      });
    });

    const data = {
      total: data_total,
      data: updatedResult,
    };

    console.log(result);
    return data;
  }

  // Doesn't have init cash
  const { period, ...filterWithoutPeriod } = filter1;
  const result = await this.groupingAccountByCategory(filterWithoutPeriod, req);
  const updatedResult = await Promise.all(
    result.map(async (category) => {
      const updatedAccounts = await Promise.all(
        category.account.map(async ({ amount, ...rest }) => {
          const changeDebit = await journal.serviceDetail.sumJournalTransactionDetailByAccType(filter2, rest.id, 'debit');
          const changeCredit = await journal.serviceDetail.sumJournalTransactionDetailByAccType(filter2, rest.id, 'credit');

          return {
            ...rest,
            beginningBalance: {
              debit: 0,
              credit: 0,
            },
            changes: {
              debit: changeDebit ?? 0,
              credit: changeCredit ?? 0,
            },
            endingBalance: {
              debit: rest.isDebit ? 0 + changeDebit - changeCredit : 0,
              credit: !rest.isDebit ? 0 + changeCredit - changeDebit : 0,
            },
          };
        })
      );

      return {
        ...category,
        account: updatedAccounts,
      };
    })
  );

  const report = {
    total: {
      total_debit_beginning_balance: 0,
      total_credit_beginning_balance: 0,
      total_debit_changes: 0,
      total_credit_changes: 0,
      total_debit_ending_balance: 0,
      total_credit_ending_balance: 0,
    },
    data: updatedResult,
  };

  return report;
};
