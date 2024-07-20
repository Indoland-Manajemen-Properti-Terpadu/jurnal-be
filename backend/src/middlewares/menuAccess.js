const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');

const menuAccess =
  (menuId, method = '') =>
  (req, _, next) => {
    const user = req.user;

    if (user.role !== 'superadmin') {
      const menuAccess = user.mergedPermissions.find((e) => e.menu.menuId === menuId && e[method] === true);
      if (!menuAccess) next(new ApiError(httpStatus.FORBIDDEN, 'Forbidden Access Role'));
    }

    return next();
  };

module.exports = menuAccess;
