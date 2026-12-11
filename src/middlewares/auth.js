const passport = require('passport');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const apiTokenAuth = require('./apiTokenAuth');
const { API_TOKEN_HEADER, isApiTokenRoute } = require('../utils/apiToken');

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
  if (req.headers[API_TOKEN_HEADER]) {
    // the API token is only honoured on the routes consumed by external apps
    if (!isApiTokenRoute(req)) return next(new ApiError(httpStatus.FORBIDDEN, 'Forbidden'));
    return apiTokenAuth()(req, res, next);
  }

  return new Promise((resolve, reject) => {
    passport.authenticate('jwt', { session: false }, verifyCallback(req, resolve, reject))(req, res, next);
  })
    .then(() => next())
    .catch((err) => next(err));
};

module.exports = auth;
