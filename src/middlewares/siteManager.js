const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const logger = require('../config/logger');

/**
 * Limited rollout of "Manage Sites": only the emails in `config.siteManagerEmails` may use it,
 * regardless of role (even Super Admin and legacy `superadmin`). Use after `auth()`.
 * The API token has no email, so it is always refused here.
 */
const siteManager = (req, _, next) => {
  const email = String(req.user?.email || '').toLowerCase();

  if (!email || !config.siteManagerEmails.includes(email)) {
    logger.warn('Manage Sites access denied', { userId: req.user?.id });
    return next(new ApiError(httpStatus.FORBIDDEN, 'Manage Sites is not available for your account'));
  }
  return next();
};

module.exports = siteManager;
