const passport = require('passport');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');

const verifyCallback = (req, resolve, reject) => async (err, user, info) => {
  if (err || info || !user) {
    return reject(new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate'));
  }

  if (user.isEmailVerified === 'inactive') {
    return reject(new ApiError(httpStatus.UNAUTHORIZED, 'Not verified email'));
  }

  req.user = user;
  req.site = user.site;

  resolve();
};

const auth = () => async (req, res, next) => {
  const apiToken = req.headers['x-api-token'];
  if (apiToken && apiToken === config.apiToken) {
    req.user = { role: 'superadmin', isApiToken: true };
    if (req.headers['x-site-id'] || req.query.siteId) {
      req.site = { id: req.headers['x-site-id'] || req.query.siteId };
    } else {
      req.site = {};
    }
    return next();
  }

  return new Promise((resolve, reject) => {
    passport.authenticate('jwt', { session: false }, verifyCallback(req, resolve, reject))(req, res, next);
  })
    .then(() => next())
    .catch((err) => next(err));
};

module.exports = auth;
