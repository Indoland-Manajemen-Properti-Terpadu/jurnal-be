const httpStatus = require('http-status');
// const pick = require('../utils/pick');
// const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { siteService } = require('../services');
const ApiError = require('../utils/ApiError');

const createSite = catchAsync(async (req, res) => {
  const site = await siteService.createSite(req.body);
  res.status(httpStatus.CREATED).send(site);
});

const getSiteById = catchAsync(async (req, res) => {
  const site = await siteService.getSiteById(req.params.siteId);
  res.send(site);
});

const getSiteByToken = catchAsync(async (req, res) => {
  const site = await siteService.getSiteByToken(req.body.access_token);
  if (!site) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Site not found');
  }
  res.send(site);
});

module.exports = {
  createSite,
  getSiteById,
  getSiteByToken,
};
