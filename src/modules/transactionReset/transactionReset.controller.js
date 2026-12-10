const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { assertSuperadmin } = require('./transactionReset.rules');
const service = require('./transactionReset.service');

const requireSuperadmin = (req, res, next) => {
  try {
    assertSuperadmin(req.user);
    return next();
  } catch (error) {
    return next(error);
  }
};

const resetTransactions = catchAsync(async (req, res) => {
  const result = await service.resetTransactions(req.user, req.body.confirmation);
  return ApiResponse.success(res, httpStatus.OK, 'Data transaksi site berhasil direset', result);
});

module.exports = { requireSuperadmin, resetTransactions };
