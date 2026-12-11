const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { omitValueFields } = require('./stock.values');

/** Whether the user may see what stock is worth (menu `STOCK_VALUE`, "Nilai Persediaan"). */
const canSeeStockValue = (user) => menuAccess.can(user, MENU.STOCK_VALUE, ACCESS_METHOD.READ);

/**
 * Route middleware: the JSON answer of the route loses its money fields unless the user holds `STOCK_VALUE`.
 * The user is read when the answer is sent, so it can sit before or after `auth()` in the route.
 */
const hideStockValues = (req, res, next) => {
  const send = res.json.bind(res);
  // the answer is an `ApiResponse` instance with documents inside: what a client receives is its JSON form, so that is
  // what gets filtered
  res.json = (body) => send(canSeeStockValue(req.user) ? body : omitValueFields(JSON.parse(JSON.stringify(body))));
  next();
};

/** An export carries the values in its sheets: refuse it to a role that may not see them. */
const assertCanSeeStockValue = (user) => {
  if (!canSeeStockValue(user)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Anda tidak punya hak melihat nilai persediaan, jadi tidak bisa mengekspor');
  }
};

module.exports = { canSeeStockValue, hideStockValues, assertCanSeeStockValue };
