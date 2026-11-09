const httpStatus = require('http-status');
const pick = require('../utils/pick');
// const ApiError = require('$/utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { siteService } = require('../services');
const ApiError = require('../utils/ApiError');
const ApiResponse = require('../utils/ApiResponse');
const logger = require('../config/logger');

const createSite = catchAsync(async (req, res) => {
  const site = await siteService.createSite(req.body);
  return ApiResponse.success(res, httpStatus.CREATED, 'Berhasil membuat data site', site);
});

const createManagedSite = catchAsync(async (req, res) => {
  const site = await siteService.createSite(req.body);
  logger.info('Site created via Manage Sites', { siteId: site.id, by: req.user.id });
  return ApiResponse.success(res, httpStatus.CREATED, 'Berhasil membuat site beserta Super Admin', site);
});

const updateSite = catchAsync(async (req, res) => {
  const site = await siteService.updateSiteById(req.params.siteId, req.body);
  logger.info('Site updated via Manage Sites', { siteId: site.id, by: req.user.id });
  return ApiResponse.success(res, httpStatus.OK, 'Berhasil mengubah data site', site);
});

const getSites = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['name']);
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await siteService.querySites(filter, options);

  return ApiResponse.success(res, httpStatus.OK, 'Berhasil mendapatkan data site', result);
});

const getSiteById = catchAsync(async (req, res) => {
  const site = await siteService.getSiteById(req.params.siteId);

  return ApiResponse.success(res, httpStatus.OK, 'Berhasil mendapatkan data site', site);
});

const getSiteByToken = catchAsync(async (req, res) => {
  const site = await siteService.getSiteByToken(req.body.access_token);
  if (!site) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Site not found');
  }
  return ApiResponse.success(res, httpStatus.OK, 'Berhasil mendapatkan data site', site);
});

const deleteSite = catchAsync(async (req, res) => {
  await siteService.deleteSiteById(req.params.siteId);
  return ApiResponse.success(res, httpStatus.OK, 'Berhasil menghapus data site', null);
});

module.exports = {
  createSite,
  createManagedSite,
  updateSite,
  getSites,
  getSiteById,
  getSiteByToken,
  deleteSite,
};
