const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');

const ASSET_CATEGORY_IDS = ['KB', 'AP', 'PSD', 'ALL', 'AT', 'DA', 'ALN'];
const CURRENT_ASSET_CATEGORY_IDS = ['KB', 'AP', 'PSD', 'ALL'];
const NON_CURRENT_ASSET_CATEGORY_IDS = ['AT'];
const DEPRECIATION_CATEGORY_IDS = ['DA', 'ALN'];
const LIABILITY_CATEGORY_IDS = ['AH', 'KLL', 'KJP'];
const EQUITY_CATEGORY_IDS = ['EKU'];
const REVENUE_CATEGORY_IDS = ['PEN', 'PLN'];
const EXPENSE_CATEGORY_IDS = ['HPP', 'BEB', 'BLN'];
const RETAINED_EARNINGS_CATEGORY_ID = 'EKU';
const RETAINED_EARNINGS_CATEGORY_NAME = 'Ekuitas';
const RETAINED_EARNINGS_ACCOUNT_NAME = 'Laba Tahun Berjalan';

const normalizeCategoryId = (value) => (value ? `${value}`.trim().toUpperCase() : null);

module.exports.getBalanceSheet = async ({ site, endDate }) => {
  if (!site || !mongoose.Types.ObjectId.isValid(site)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid site id');
  }

  if (!endDate || !moment(endDate).isValid()) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid endDate');
  }

  const siteId = new mongoose.Types.ObjectId(site);
  const cutoffDate = moment(endDate).endOf('day').toDate();

  const accountBalances = await JournalTransactionDetail.aggregate([
    {
      $match: {
        site: siteId,
        deleted: false,
        transactionDate: { $lte: cutoffDate },
      },
    },
    {
      $group: {
        _id: '$account',
        totalDebit: { $sum: { $ifNull: ['$debit', 0] } },
        totalCredit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
    {
      $lookup: {
        from: 'accounts',
        localField: '_id',
        foreignField: '_id',
        as: 'account',
      },
    },
    {
      $unwind: {
        path: '$account',
        preserveNullAndEmptyArrays: false,
      },
    },
    {
      $match: {
        'account.deleted': false,
      },
    },
    {
      $lookup: {
        from: 'categoryaccounts',
        localField: 'account.category',
        foreignField: '_id',
        as: 'category',
      },
    },
    {
      $unwind: {
        path: '$category',
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $addFields: {
        normalizedCategoryId: {
          $toUpper: {
            $trim: {
              input: { $ifNull: ['$category.categoryID', ''] },
            },
          },
        },
      },
    },
    {
      $addFields: {
        section: {
          $switch: {
            branches: [
              {
                case: { $in: ['$normalizedCategoryId', ASSET_CATEGORY_IDS] },
                then: 'assets',
              },
              {
                case: { $in: ['$normalizedCategoryId', LIABILITY_CATEGORY_IDS] },
                then: 'liabilities',
              },
              {
                case: { $in: ['$normalizedCategoryId', EQUITY_CATEGORY_IDS] },
                then: 'equity',
              },
              {
                case: { $in: ['$normalizedCategoryId', REVENUE_CATEGORY_IDS] },
                then: 'revenue',
              },
              {
                case: { $in: ['$normalizedCategoryId', EXPENSE_CATEGORY_IDS] },
                then: 'expense',
              },
            ],
            default: {
              $cond: [{ $eq: ['$category.isDebit', true] }, 'assets', 'liabilities'],
            },
          },
        },
      },
    },
    {
      $addFields: {
        balance: {
          $switch: {
            branches: [
              {
                case: { $eq: ['$section', 'assets'] },
                then: { $subtract: ['$totalDebit', '$totalCredit'] },
              },
              {
                case: { $in: ['$section', ['liabilities', 'equity', 'revenue']] },
                then: { $subtract: ['$totalCredit', '$totalDebit'] },
              },
              {
                case: { $eq: ['$section', 'expense'] },
                then: { $subtract: ['$totalDebit', '$totalCredit'] },
              },
            ],
            default: {
              $cond: [
                { $eq: ['$category.isDebit', true] },
                { $subtract: ['$totalDebit', '$totalCredit'] },
                { $subtract: ['$totalCredit', '$totalDebit'] },
              ],
            },
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        accountId: '$account._id',
        accountNumber: '$account.accountNumber',
        accountName: '$account.name',
        categoryId: '$category.categoryID',
        categoryName: '$category.name',
        section: 1,
        totalDebit: 1,
        totalCredit: 1,
        balance: 1,
      },
    },
    {
      $sort: {
        accountNumber: 1,
      },
    },
  ]);

  const currentAssets = [];
  const nonCurrentAssets = [];
  const depreciationAmortization = [];
  const liabilities = [];
  const equity = [];
  let revenueTotal = 0;
  let expenseTotal = 0;

  accountBalances.forEach((item) => {
    const { section } = item;
    const normalizedCategoryId = normalizeCategoryId(item.categoryId);
    const accountItem = {
      accountId: item.accountId,
      accountNumber: item.accountNumber,
      accountName: item.accountName,
      categoryId: normalizedCategoryId,
      categoryName: item.categoryName || null,
      balance: item.balance || 0,
    };

    if (section === 'assets') {
      if (CURRENT_ASSET_CATEGORY_IDS.includes(normalizedCategoryId)) {
        currentAssets.push(accountItem);
      } else if (NON_CURRENT_ASSET_CATEGORY_IDS.includes(normalizedCategoryId)) {
        nonCurrentAssets.push(accountItem);
      } else if (DEPRECIATION_CATEGORY_IDS.includes(normalizedCategoryId)) {
        depreciationAmortization.push(accountItem);
      } else {
        currentAssets.push(accountItem);
      }
      return;
    }

    if (section === 'liabilities') {
      liabilities.push(accountItem);
      return;
    }

    if (section === 'equity') {
      equity.push(accountItem);
      return;
    }

    if (section === 'revenue') {
      revenueTotal += accountItem.balance;
      return;
    }

    if (section === 'expense') {
      expenseTotal += accountItem.balance;
    }
  });

  const netProfit = revenueTotal - expenseTotal;

  equity.push({
    accountId: null,
    accountNumber: null,
    accountName: RETAINED_EARNINGS_ACCOUNT_NAME,
    categoryId: RETAINED_EARNINGS_CATEGORY_ID,
    categoryName: RETAINED_EARNINGS_CATEGORY_NAME,
    balance: netProfit,
  });

  const totalCurrentAssets = currentAssets.reduce((sum, item) => sum + item.balance, 0);
  const totalNonCurrentAssets = nonCurrentAssets.reduce((sum, item) => sum + item.balance, 0);
  const totalDepreciationAmortization = depreciationAmortization.reduce((sum, item) => sum + item.balance, 0);
  const totalAssets = totalCurrentAssets + totalNonCurrentAssets + totalDepreciationAmortization;
  const totalLiabilities = liabilities.reduce((sum, item) => sum + item.balance, 0);
  const totalEquity = equity.reduce((sum, item) => sum + item.balance, 0);

  return {
    endDate: moment(cutoffDate).format('YYYY-MM-DD'),
    assets: {
      currentAssets,
      nonCurrentAssets,
      depreciationAmortization,
      totalCurrentAssets,
      totalNonCurrentAssets,
      totalDepreciationAmortization,
    },
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity,
  };
};
