const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./approval.service');

module.exports.getApprovalRules = catchAsync(async (req, res) => {
  const result = await service.getApprovalRules(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Alur persetujuan berhasil diambil', result);
});

module.exports.getSelectableRoles = catchAsync(async (req, res) => {
  const result = await service.getSelectableRoles(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar role approver berhasil diambil', result);
});

module.exports.updateApprovalRule = catchAsync(async (req, res) => {
  const result = await service.updateApprovalRule(req.site.id, req.params.key, req.body, req);
  return ApiResponse.success(res, httpStatus.OK, 'Alur persetujuan berhasil diubah', result);
});
