const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');

const menuAccess =
  (menuId, method = '') =>
  (req, _, next) => {
    const { user } = req;

    // the external app principal is already restricted to its own routes by `auth`
    // user.role `superadmin` can bypass this access role
    if (user.isApiToken || user.role === 'superadmin') return next();

    const hasAccess = (user.mergedPermissions || []).some((e) => e.menu?.menuId === menuId && e[method] === true);
    if (!hasAccess) return next(new ApiError(httpStatus.FORBIDDEN, 'Forbidden Access Role'));

    return next();
  };

module.exports = menuAccess;
