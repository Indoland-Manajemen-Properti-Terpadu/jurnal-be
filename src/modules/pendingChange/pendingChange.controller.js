const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const pendingChangeService = require('./pendingChange.service');
const ApiResponse = require('../../utils/ApiResponse');

module.exports.getPendingChanges = catchAsync(async (req, res) => {
  const result = await pendingChangeService.getPendingChanges(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get pending changes success', result);
});

module.exports.getPendingChangesCount = catchAsync(async (req, res) => {
  const result = await pendingChangeService.getPendingChangesCount(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get pending changes count success', result);
});

module.exports.approvePendingChange = catchAsync(async (req, res) => {
  const result = await pendingChangeService.approvePendingChange(req.params.pendingChangeId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pending change approved', result);
});

module.exports.approveAllPendingChanges = catchAsync(async (req, res) => {
  const result = await pendingChangeService.approveAllPendingChanges(req.body.type, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'All pending changes of type approved', result);
});

module.exports.getPendingChangeSetting = catchAsync(async (req, res) => {
  const result = await pendingChangeService.getPendingChangeSetting(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get pending change setting success', result);
});

module.exports.updatePendingChangeSetting = catchAsync(async (req, res) => {
  const result = await pendingChangeService.updatePendingChangeSetting(req.site.id, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Pending change setting updated successfully', result);
});

module.exports.runAutoApproveJob = catchAsync(async (req, res) => {
  const result = await pendingChangeService.processScheduledAutoApprove(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Scheduled auto-approve processed', result);
});
