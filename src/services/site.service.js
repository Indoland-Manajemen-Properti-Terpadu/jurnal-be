const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Site } = require('../models');
const ApiError = require('../utils/ApiError');
const accountService = require('../modules/account/account.service');

/**
 * Create a site
 * @param {Object} body
 * @returns {Promise<Site>}
 */
const createSite = async (body) => {
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
  }

  const session = await mongoose.startSession();
  session.startTransaction();
  try {    
    const [site] = await Site.create([{
      name: body.name,
      accessKey: body.accessKey,
      external_site_id: body.external_site_id,
    }], { session });
    await accountService.migrateAccount(site, session);

    await session.commitTransaction();
    return site;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const getSiteById = async (id) => {
  return Site.findById(id).exec();
};

const getSiteByToken = async (accessKey) => {
  return Site.findOne({ accessKey }).exec();
};

const getSiteByExternalSiteId = async (externalSiteId) => {
  return Site.findOne({ external_site_id: String(externalSiteId) }).exec();
};

module.exports = {
  createSite,
  getSiteById,
  getSiteByToken,
  getSiteByExternalSiteId,
};
