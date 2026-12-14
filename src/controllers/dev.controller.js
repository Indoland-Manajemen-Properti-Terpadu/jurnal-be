const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const ApiResponse = require('../utils/ApiResponse');
const siteResetService = require('../modules/siteReset/siteReset.service');

const resetData = catchAsync(async (req, res) => {
  const result = await siteResetService.resetSite(req.user, req.body.confirmation);
  return ApiResponse.success(res, httpStatus.OK, 'Data site berhasil dikembalikan ke kondisi awal', result);
});

module.exports = { resetData };
