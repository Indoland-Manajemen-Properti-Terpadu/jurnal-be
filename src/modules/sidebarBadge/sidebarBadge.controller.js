const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./sidebarBadge.service');

module.exports.getSidebarBadgeCounts = catchAsync(async (req, res) => {
  const counts = await service.getSidebarBadgeCounts(req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Hitungan badge sidebar berhasil diambil', counts);
});
