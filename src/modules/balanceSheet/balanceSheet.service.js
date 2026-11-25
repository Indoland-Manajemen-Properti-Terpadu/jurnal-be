const httpStatus = require('http-status');
const moment = require('moment');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const settingService = require('../setting/setting.service');
const profitLossService = require('../profitLoss/profitLoss.service');
const { roundMoney } = require('../../utils/money');
const { headPathResolver, accumulateHeadTotals } = require('./balanceSheet.calc');

const ASSET_CATEGORY_IDS = ['KB', 'AR', 'PSD', 'ALL', 'AT', 'DA', 'ALN'];
const CURRENT_ASSET_CATEGORY_IDS = ['KB', 'AR', 'PSD', 'ALL'];
const NON_CURRENT_ASSET_CATEGORY_IDS = ['AT', 'ALN'];
const DEPRECIATION_CATEGORY_IDS = ['DA'];
const LIABILITY_CATEGORY_IDS = ['AP', 'KLL', 'KJP'];
const EQUITY_CATEGORY_IDS = ['EKU'];
const REVENUE_CATEGORY_IDS = ['PDP', 'PLN'];
const EXPENSE_CATEGORY_IDS = ['HPP', 'BOP', 'BLN'];
const RETAINED_EARNINGS_CATEGORY_ID = 'EKU';
const RETAINED_EARNINGS_CATEGORY_NAME = 'Ekuitas';
const RETAINED_EARNINGS_ACCOUNT_NAME = 'Laba Tahun Berjalan';
// profit of periods before the running year that no closing journal has moved to retained earnings yet
const EARLIER_PROFIT_ACCOUNT_NAME = 'Laba Periode Lalu (belum ditutup)';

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
  const { precision, negativeFormat } = await settingService.getReportNumberFormat(site);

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

  // Postings sit on sub accounts. Each line says which head account it belongs to (`headAccountId`, the direct head,
  // and `headPath`, every head from the top level down), and `headAccounts` holds the subtotal of every head at every
  // level, so the report can nest sub accounts under their heads without counting a head twice.
  const siteAccounts = await Account.find({ site: siteId, deleted: false }, 'accountNumber name subAccount')
    .setOptions({ autopopulate: false })
    .lean();
  const headPathOf = headPathResolver(siteAccounts);
  const accountLines = [];

  const currentAssets = [];
  const nonCurrentAssets = [];
  const depreciationAmortization = [];
  const liabilities = [];
  const equity = [];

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
      headAccountId: null,
      headAccountNumber: null,
      headAccountName: null,
      headPath: headPathOf(item.accountId),
    };
    const head = accountItem.headPath[accountItem.headPath.length - 1];
    if (head) {
      accountItem.headAccountId = head.accountId;
      accountItem.headAccountNumber = head.accountNumber;
      accountItem.headAccountName = head.accountName;
    }
    accountLines.push({ section, balance: accountItem.balance, headPath: accountItem.headPath });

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
    }

    // the profit of the nominal accounts is not listed here: it is one line of the equity, computed by the profit &
    // loss so that both reports can never differ (§3.4 of the profit & loss specification)
  });

  // The profit of the nominal accounts, split in two lines of the equity. Both come from the profit & loss, so the
  // report and the balance sheet can never differ (§3.4 of the profit & loss specification):
  // - "Laba Tahun Berjalan" = the profit & loss of 1 January up to the cutoff, exactly what the report shows;
  // - the rest = profit of earlier periods that no closing journal has moved to retained earnings yet, so that the
  //   two lines together still equal every journal up to the cutoff and the sheet keeps balancing.
  const [totalProfit, currentYearProfit] = await Promise.all([
    profitLossService.getNetProfit({ site, endDate: cutoffDate, includeClosing: true }),
    profitLossService.getNetProfit({
      site,
      startDate: moment(cutoffDate).startOf('year').toDate(),
      endDate: cutoffDate,
    }),
  ]);
  const earlierProfit = totalProfit - currentYearProfit;

  equity.push({
    accountId: null,
    accountNumber: null,
    accountName: RETAINED_EARNINGS_ACCOUNT_NAME,
    categoryId: RETAINED_EARNINGS_CATEGORY_ID,
    categoryName: RETAINED_EARNINGS_CATEGORY_NAME,
    balance: currentYearProfit,
  });
  if (roundMoney(earlierProfit, precision) !== 0) {
    equity.push({
      accountId: null,
      accountNumber: null,
      accountName: EARLIER_PROFIT_ACCOUNT_NAME,
      categoryId: RETAINED_EARNINGS_CATEGORY_ID,
      categoryName: RETAINED_EARNINGS_CATEGORY_NAME,
      balance: earlierProfit,
    });
  }

  const totalCurrentAssets = currentAssets.reduce((sum, item) => sum + item.balance, 0);
  const totalNonCurrentAssets = nonCurrentAssets.reduce((sum, item) => sum + item.balance, 0);
  const totalDepreciationAmortization = depreciationAmortization.reduce((sum, item) => sum + item.balance, 0);
  const totalAssets = totalCurrentAssets + totalNonCurrentAssets + totalDepreciationAmortization;
  const totalLiabilities = liabilities.reduce((sum, item) => sum + item.balance, 0);
  const totalEquity = equity.reduce((sum, item) => sum + item.balance, 0);

  // totals above add up the raw balances; every amount is rounded to the precision of the site only here
  const round = (value) => roundMoney(value, precision);
  const rounded = (items) => items.map((item) => ({ ...item, balance: round(item.balance) }));

  return {
    endDate: moment(cutoffDate).format('YYYY-MM-DD'),
    precision,
    negativeFormat,
    assets: {
      currentAssets: rounded(currentAssets),
      nonCurrentAssets: rounded(nonCurrentAssets),
      depreciationAmortization: rounded(depreciationAmortization),
      totalCurrentAssets: round(totalCurrentAssets),
      totalNonCurrentAssets: round(totalNonCurrentAssets),
      totalDepreciationAmortization: round(totalDepreciationAmortization),
    },
    liabilities: rounded(liabilities),
    equity: rounded(equity),
    headAccounts: rounded(accumulateHeadTotals(accountLines)),
    totalAssets: round(totalAssets),
    totalLiabilities: round(totalLiabilities),
    totalEquity: round(totalEquity),
  };
};
