const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');

const hasRight = (user, menuId, method) =>
  (user.mergedPermissions || []).some((e) => e.menu?.menuId === menuId && e[method] === true);

const createMiddleware = (menuIds, method) => {
  const middleware = (req, _, next) => {
    const { user } = req;

    // the external app principal is already restricted to its own routes by `auth`
    // user.role `superadmin` can bypass this access role
    if (user.isApiToken || user.role === 'superadmin') return next();

    if (!menuIds.some((menuId) => hasRight(user, menuId, method))) {
      return next(new ApiError(httpStatus.FORBIDDEN, 'Forbidden Access Role'));
    }
    return next();
  };
  // read by `npm run check:permissions` to verify that every route is protected
  middleware.menuAccess = { menuIds, method };
  return middleware;
};

/**
 * Require `method` access on a menu.
 * @param {string} menuId - one of `MENU` in `constant/roles.js`
 * @param {string} method - one of `ACCESS_METHOD`
 */
const menuAccess = (menuId, method = '') => createMiddleware([menuId], method);

/**
 * Require `method` access on at least one of the menus.
 */
menuAccess.any = (menuIds, method = '') => createMiddleware(menuIds, method);

/**
 * Whether the user holds `method` on one of the menus (same rule as the middleware), for services that show
 * more to users with a wider right (e.g. every purchase request instead of only their own).
 * @param {Object} user - `req.user`
 * @param {string|string[]} menuIds
 * @param {string} method
 */
menuAccess.can = (user, menuIds, method) =>
  !!user &&
  (user.isApiToken || user.role === 'superadmin' || [].concat(menuIds).some((menuId) => hasRight(user, menuId, method)));

module.exports = menuAccess;
