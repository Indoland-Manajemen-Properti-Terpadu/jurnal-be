const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const balanceSheetService = require('./balanceSheet.service');

module.exports.getBalanceSheet = catchAsync(async (req, res) => {
  const { date, endDate } = req.query;
  const cutoffDate = endDate || date;

  const data = await balanceSheetService.getBalanceSheet({
    site: req.site.id,
    endDate: cutoffDate,
  });

  return ApiResponse.success(res, httpStatus.OK, 'Get balance sheet success', data);
});
