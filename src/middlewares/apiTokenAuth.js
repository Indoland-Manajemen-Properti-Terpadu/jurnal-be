const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');

const apiTokenAuth = (req, res, next) => {
  const apiToken = req.headers['x-api-token'];
  if (!apiToken || apiToken !== config.apiToken) {
    return next(new ApiError(httpStatus.UNAUTHORIZED, 'Invalid API Token'));
  }

  // Set mock user and site to satisfy subsequent middlewares or controllers
  req.user = { role: 'superadmin', isApiToken: true };
  if (req.headers['x-site-id'] || req.query.siteId) {
    req.site = { id: req.headers['x-site-id'] || req.query.siteId };
  } else {
    req.site = {};
  }

  next();
};

module.exports = apiTokenAuth;
