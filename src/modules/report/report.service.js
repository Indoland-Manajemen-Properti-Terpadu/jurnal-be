/* eslint-disable no-unused-expressions */
/* eslint-disable no-console */
/* eslint-disable array-callback-return */
const moment = require('moment');
const journal = require('../journal');
const account = require('../account');
const categoryAccount = require('../categoryAccount');
const config = require('../config');
const { idMap } = require('../../utils/arrayMap');
const { pick, groupBy, sortBy, values } = require('lodash');
const { TAX_RATE } = require('../../constant/config');
const { ld } = require('../../utils/lodash');
const {
  beginningBalanceDebit,
  beginningBalanceCredit,
  changesBalanceDebit,
  changesBalanceCredit,
  endingBalanceDebit,
  endingBalanceCredit,
} = require('../../utils/trialBalanceReport');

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

module.exports.getReportBalance = async (filter) => {
  const { fromDate, toDate, site } = filter;

  const categoryIDs = ['CA', 'OCA', 'FA', 'IA', 'LTI', 'ONCA', 'CL', 'NCL', 'OWE'];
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

  const jtd = await JournalTransactionDetail.find({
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
    categories.map((category) => {
      const accounts = accountGroupCategory[category.id].map((_account) => {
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
      });
      return {
        ...category.toJSON(),
        accounts: [
          ...accounts,
          {
            isBold: true,
            name: 'Total ' + category.name,
            totalAmount: accounts.reduce((a, b) => a + b.totalAmount, 0),
          },
        ],
      };
    }),
    (item) => categoryIDs.indexOf(item.categoryID)
  )
    .map((_cat) => ({ [_cat.categoryID]: pick(_cat, ['name', 'accounts']) }))
    .reduce((a, b) => ({ ...a, ...b }), {});

  const codeTotalAssets = ['CA', 'OCA', 'FA', 'IA', 'LTI', 'ONCA'];
  const totalAssets = codeTotalAssets.reduce((sum, code) => {
    const accounts = output[code]?.accounts || [];
    const subtotal = accounts.filter((account) => account.isBold).reduce((acc, account) => acc + account.totalAmount, 0);
    return sum + subtotal;
  }, 0);

  const codeCurrentLiabilities = ['CL', 'NCL'];
  const totalCurrentLiabilities = codeCurrentLiabilities.reduce((sum, code) => {
    const accounts = output[code]?.accounts || [];
    const subtotal = accounts.filter((account) => account.isBold).reduce((acc, account) => acc + account.totalAmount, 0);
    return sum + subtotal;
  }, 0);

  const codeOwe = ['OWE'];
  const totalOwe = codeOwe.reduce((sum, code) => {
    const accounts = output[code]?.accounts || [];
    const subtotal = accounts.filter((account) => account.isBold).reduce((acc, account) => acc + account.totalAmount, 0);
    return sum + subtotal;
  }, 0);

  const summary = {
    name: 'Balance Sheet Summary',
    accounts: [
      {
        name: 'Total Assets',
        totalAmount: totalAssets,
      },
      {
        name: 'Total Liabilities',
        totalAmount: totalCurrentLiabilities,
      },
      {
        name: "Total Owner's Equity",
        totalAmount: totalOwe,
      },
      {
        isBold: true,
        name: "Total Liabilities & Owner's Equity",
        totalAmount: totalOwe + totalCurrentLiabilities,
      },
    ],
  };
  output.SUM = summary;

  const result = {
    total: {
      totalAssets,
      totalCurrentLiabilities,
      totalOwe,
      totalLiabilitiesAndOwe: totalOwe + totalCurrentLiabilities,
    },
    account: values(output),
  };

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

  return values(output);
};

module.exports.getTrialBalanceReport = async (filter) => {
  const { fromDate, toDate, site } = filter;

  const accounts = await Account.find({ site })
    .setOptions({ autopopulate: false })
    .populate({
      path: 'category',
    })
    .sort({ accountNumber: 1 });

  const jtds = await JournalTransactionDetail.find({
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

  const modifyAccounts = accounts.map((acc) => {
    const obj = acc.toJSON();
    return {
      ...obj,
      beginningBalance: {
        debit: beginningBalanceDebit(jtds, acc),
        credit: beginningBalanceCredit(jtds, acc),
      },
      changes: {
        debit: changesBalanceDebit(jtds, acc),
        credit: changesBalanceCredit(jtds, acc),
      },
      endingBalance: {
        debit: acc.category.isDebit
          ? endingBalanceDebit(
              beginningBalanceDebit(jtds, acc),
              changesBalanceDebit(jtds, acc),
              changesBalanceCredit(jtds, acc)
            )
          : endingBalanceCredit(
              beginningBalanceDebit(jtds, acc),
              changesBalanceDebit(jtds, acc),
              changesBalanceCredit(jtds, acc)
            ),
        credit: acc.category.isDebit
          ? endingBalanceCredit(
              beginningBalanceCredit(jtds, acc),
              changesBalanceDebit(jtds, acc),
              changesBalanceCredit(jtds, acc)
            )
          : endingBalanceDebit(
              beginningBalanceDebit(jtds, acc),
              changesBalanceDebit(jtds, acc),
              changesBalanceCredit(jtds, acc)
            ),
      },
    };
  });

  const groupedAccounts = ld
    .chain(modifyAccounts)
    .groupBy('category.name')
    .map((accounts, categoryName) => ({
      category: categoryName,
      account: accounts.map((account) => ({
        id: account.id,
        type: account.type,
        name: account.name,
        accountNumber: account.accountNumber,
        isDebit: account.category.isDebit,
        beginningBalance: account.beginningBalance,
        changes: account.changes,
        endingBalance: account.endingBalance,
      })),
    }))
    .value();

  const report = {
    total: {
      totalDebitBeginningBalance: modifyAccounts.reduce((a, b) => a + b.beginningBalance.debit, 0),
      totalCreditBeginningBalance: modifyAccounts.reduce((a, b) => a + b.beginningBalance.credit, 0),
      totalDebitChanges: modifyAccounts.reduce((a, b) => a + b.changes.debit, 0),
      totalCreditChanges: modifyAccounts.reduce((a, b) => a + b.changes.credit, 0),
      totalDebitEndingBalance: modifyAccounts.reduce((a, b) => a + b.endingBalance.debit, 0),
      totalCreditEndingBalance: modifyAccounts.reduce((a, b) => a + b.endingBalance.credit, 0),
    },
    data: groupedAccounts,
  };

  return report;
};

module.exports.getEquityChangesReport = async (filter) => {
  const { fromDate, toDate, site } = filter;
  const categoryIDs = ['OWE'];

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

  const jtd = await JournalTransactionDetail.find({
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

  const accountGroupCategory = groupBy(accounts, 'category.id');

  const output = sortBy(
    categories.map((category) => {
      const accounts = accountGroupCategory[category.id].map((_account) => {
        let endingBalance = 0;

        const filter = jtd.filter((d) => d.transactionType === 'OPENING_BALANCE' && _account.id === d.account.id);

        const beginningBalance = filter.reduce((a, b) => a + b.credit || a + b.debit, 0);
        const changesDebit = jtd
          .filter((d) => !d.transactionType === 'OPENING_BALANCE' && _account.id === d.account.id)
          .reduce((a, b) => a + b.debit || 0, 0);
        const changesCredit = jtd
          .filter((d) => !d.transactionType === 'OPENING_BALANCE' && _account.id === d.account.id)
          .reduce((a, b) => a + b.credit || 0, 0);

        if (!_account.isContra) {
          endingBalance = beginningBalance + changesCredit - changesDebit;
        } else {
          endingBalance = beginningBalance + changesDebit - changesCredit;
        }

        return {
          isBold: false,
          ...pick(_account, ['name', 'accountNumber']),
          beginningBalance: beginningBalance,
          changesDebit: changesDebit,
          changesCredit: changesCredit,
          endingBalance: endingBalance,
        };
      });
      return {
        ...category.toJSON(),
        accounts: [
          ...accounts,
          {
            isBold: true,
            name: 'Total',
            accountNumber: '',
            beginningBalance: accounts.reduce((a, b) => a + b.beginningBalance, 0),
            changesDebit: accounts.reduce((a, b) => a + b.changesDebit, 0),
            changesCredit: accounts.reduce((a, b) => a + b.changesCredit, 0),
            endingBalance: accounts.reduce((a, b) => a + b.endingBalance, 0),
          },
        ],
      };
    })
  )
    .map((category) => {
      const { id, isDebit, deleted, createdAt, updatedAt, ...rest } = category;
      return rest;
    })
    .reduce((a, b) => ({ ...a, ...b }), {});

  return output;
};

module.exports.getGeneralLedgerReport = async (filter) => {
  const { fromDate, toDate, site } = filter;

  const transactions = await JournalTransaction.find({
    site,
    transactionDate: {
      $gte: moment(fromDate).startOf('day').toDate(),
      $lte: moment(toDate).endOf('day').toDate(),
    },
  }).populate({
    path: 'transactionDetail',
    populate: {
      path: 'account',
      model: 'Account',
    },
  });

  const groupedTransactions = {};

  // Group transactions by account name
  transactions.map((transaction) => {
    transaction.transactionDetail.map((detail) => {
      let isDebit = detail.account.category.isDebit;

      if (detail.account.isContra) {
        isDebit = !isDebit;
      }

      let total = 0;
      const accountName = detail.account.name;
      const accountNumber = detail.account.accountNumber;
      const debit = detail.debit ? detail.debit : 0;
      const credit = detail.credit ? detail.credit : 0;

      if (isDebit) {
        total = debit - credit;
      } else {
        total = credit - debit;
      }

      if (!groupedTransactions[accountName]) {
        groupedTransactions[accountName] = {
          accountNumber,
          transactions: [],
        };
      }

      if (transaction.transactionNumber !== 0) {
        groupedTransactions[accountName].transactions.push({
          transactionDate: transaction.transactionDate,
          transactionName: `Journal Entry #${transaction.transactionNumber}`,
          debit: debit,
          credit: credit,
          total: total,
        });
      } else {
        groupedTransactions[accountName].beginningBalance = {
          transactionDate: transaction.transactionDate,
          transactionName: 'Beginning Balance',
          debit: debit,
          credit: credit,
          total: total,
        };
      }
    });
  });

  // Add "Ending Balance" to each group
  Object.keys(groupedTransactions).map((accountName) => {
    const group = groupedTransactions[accountName];
    const transactionsArray = group.transactions;

    group.endingBalance = {
      transactionDate: null,
      transactionName: 'Ending Balance',
      debit: transactionsArray.reduce((a, b) => a + b.debit, 0) + group.beginningBalance?.debit,
      credit: transactionsArray.reduce((a, b) => a + b.credit, 0) + group.beginningBalance?.credit,
      total: transactionsArray.reduce((a, b) => a + b.total, 0) + group.beginningBalance?.total,
    };
  });

  // Convert groupedTransactions object to array
  const result = Object.keys(groupedTransactions)
    .map((accountName) => {
      const group = groupedTransactions[accountName];
      return {
        name: accountName,
        accountNumber: group.accountNumber,
        beginningBalance: group.beginningBalance,
        transactions: group.transactions,
        endingBalance: group.endingBalance,
      };
    })
    .sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));

  return result;
};
