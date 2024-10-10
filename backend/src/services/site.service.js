const httpStatus = require('http-status');
const { Site } = require('../models');
const ApiError = require('../utils/ApiError');
const { accountService } = require('../modules/account/account.service');

/**
 * Create a site
 * @param {Object} body
 */

const createSite = async (body) => {
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
  }
  const site = await Site.create(body);
  await accountService.migrateAccount(site);
  return site;
};

const getSiteById = async (id) => {
  return Site.findById(id).exec();
};

const getSiteByToken = async (accessKey) => {
  return Site.findOne({ accessKey }).exec();
};

module.exports = {
  createSite,
  getSiteById,
  getSiteByToken,
};
