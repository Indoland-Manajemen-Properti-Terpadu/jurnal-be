const httpStatus = require('http-status');
const { Site } = require('../models');
const ApiError = require('../utils/ApiError');

/**
 * Create a site
 * @param {Object} body
 * @returns {Promise<User>}
 */
const createSite = async (body) => {
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
  }
  return Site.create(body);
};

module.exports = {
  createSite,
};
