const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const accountingPeriodService = require('./accountingPeriod.service');
const pick = require('../../utils/pick');
const ApiResponse = require('../../utils/ApiResponse');

module.exports.createPeriod = catchAsync(async (req, res) => {
  const data = {
    ...req.body,
    site: req.site.id,
    createdBy: req.user.id,
  };
  const period = await accountingPeriodService.createPeriod(data);
  return ApiResponse.success(res, httpStatus.CREATED, 'Periode berhasil dibuat', period);
});

module.exports.getPeriods = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const { type, isActive, includeDeleted } = req.query;
  if (type) filter.type = type;
  if (isActive !== undefined) filter.isActive = isActive === 'true';

  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  if (!options.sortBy) options.sortBy = 'startDate:desc';

  const data = await accountingPeriodService.getPeriods(
    filter,
    options,
    includeDeleted === true || includeDeleted === 'true'
  );
  return ApiResponse.success(res, httpStatus.OK, 'Get periods success', data);
});

module.exports.getPeriod = catchAsync(async (req, res) => {
  const data = await accountingPeriodService.getPeriod(req.params.id, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get period success', data);
});

module.exports.updatePeriod = catchAsync(async (req, res) => {
  const data = await accountingPeriodService.updatePeriod(req.params.id, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Periode berhasil diupdate', data);
});

module.exports.deletePeriod = catchAsync(async (req, res) => {
  await accountingPeriodService.deletePeriod(req.params.id, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Periode berhasil dihapus');
});

module.exports.reopenPeriod = catchAsync(async (req, res) => {
  const data = await accountingPeriodService.reopenPeriod(req.params.id, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Periode Tutup Buku berhasil dibuka kembali', data);
});

module.exports.checkDateLock = catchAsync(async (req, res) => {
  const { date } = req.query;
  const result = await accountingPeriodService.checkDateLock(date, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Check date lock success', result);
});
