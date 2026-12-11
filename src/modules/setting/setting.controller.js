const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const settingService = require('./setting.service');
const taxService = require('../tax/tax.service');
const { NumberFormat } = require('./setting.model');

// ===========================
// NUMBER FORMAT CONTROLLERS
// ===========================

module.exports.createNumberFormat = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };

  // If status is active, deactivate others of same type
  if (payload.status === 'active') {
    await NumberFormat.updateMany({ site: req.site.id, type: payload.type, status: 'active' }, { status: 'inactive' });
  }

  const nf = await settingService.createNumberFormat(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Number format created successfully', nf);
});

module.exports.getNumberFormats = catchAsync(async (req, res) => {
  const { type } = req.query;
  const data = await settingService.getNumberFormats(req.site.id, type);
  return ApiResponse.success(res, httpStatus.OK, 'Get number formats success', data);
});

module.exports.getNumberTypes = catchAsync(async (req, res) => {
  const data = await settingService.getNumberTypes(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get number format types success', data);
});

module.exports.getNumberFormatDetail = catchAsync(async (req, res) => {
  const nf = await settingService.getNumberFormatById(req.params.numberFormatId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get number format detail success', nf);
});

module.exports.updateNumberFormat = catchAsync(async (req, res) => {
  const nf = await settingService.updateNumberFormatById(req.params.numberFormatId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Number format updated successfully', nf);
});

module.exports.deleteNumberFormat = catchAsync(async (req, res) => {
  await settingService.deleteNumberFormatById(req.params.numberFormatId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Number format deleted successfully');
});

// ===========================
// ACCOUNT MAPPING CONTROLLERS
// ===========================

module.exports.getAccountMappings = catchAsync(async (req, res) => {
  const data = await settingService.getAccountMappings(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get account mappings success', data);
});

module.exports.updateAccountMapping = catchAsync(async (req, res) => {
  const mapping = await settingService.updateAccountMapping(req.params.mappingId, req.body.account, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Account mapping updated successfully', mapping);
});

module.exports.batchUpdateAccountMappings = catchAsync(async (req, res) => {
  const results = await settingService.batchUpdateAccountMappings(req.body.mappings, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Account mappings updated successfully', results);
});

module.exports.seedAccountMappings = catchAsync(async (req, res) => {
  await settingService.seedAccountMappings(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Account mappings seeded successfully');
});

// ===========================
// GENERAL SETTING CONTROLLERS
// ===========================

module.exports.getGeneralSetting = catchAsync(async (req, res) => {
  const data = await settingService.getGeneralSetting(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get general setting success', data);
});

module.exports.updateGeneralSetting = catchAsync(async (req, res) => {
  const setting = await settingService.updateGeneralSetting(req.site.id, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'General setting updated successfully', setting);
});

// ===========================
// PENDING CHANGE SETTING
// ===========================

module.exports.getPendingChangeSetting = catchAsync(async (req, res) => {
  const data = await settingService.getPendingChangeSetting(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get pending change setting success', data);
});

module.exports.updatePendingChangeSetting = catchAsync(async (req, res) => {
  const setting = await settingService.updatePendingChangeSetting(req.site.id, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Pending change setting updated successfully', setting);
});

module.exports.ensureTax = catchAsync(async (req, res) => {
  const { tax, created } = await taxService.ensureTax(req.site.id, req.body);
  return ApiResponse.success(res, created ? httpStatus.CREATED : httpStatus.OK, created ? 'Tax created' : 'Tax found', tax);
});
