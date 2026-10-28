const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const { Site } = require('../models');
const { buildApiPrincipal, verifyApiTokenRequest } = require('../utils/apiToken');

/**
 * Authenticate an external application via `x-api-token` (+ IP allowlist).
 * @param {Object} [options]
 * @param {boolean} [options.requireSite=true] - require a valid, existing `x-site-id`
 */
const apiTokenAuth = (options = {}) => {
  const { requireSite = true } = options;

  const middleware = async (req, res, next) => {
    try {
      const error = verifyApiTokenRequest(req);
      if (error) return next(error);

      const principal = buildApiPrincipal(req);
      req.user = principal;
      req.site = {};

      if (principal.siteId) {
        if (!mongoose.Types.ObjectId.isValid(principal.siteId) || !(await Site.exists({ _id: principal.siteId }))) {
          return next(new ApiError(httpStatus.BAD_REQUEST, 'Invalid site'));
        }
        req.site = { id: principal.siteId };
      } else if (requireSite) {
        return next(new ApiError(httpStatus.BAD_REQUEST, 'x-site-id is required'));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
  // read by `npm run check:permissions` to verify that every route is protected
  middleware.apiTokenAuth = true;
  return middleware;
};

module.exports = apiTokenAuth;
