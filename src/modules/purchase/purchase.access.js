const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');

/** Warehouse-only access to orders does not confer access to their prices or vendor debt. */
const canReadPrices = (actor) =>
  menuAccess.can(actor, MENU.PURCHASE, ACCESS_METHOD.CREATE) ||
  menuAccess.can(actor, MENU.PURCHASE, ACCESS_METHOD.UPDATE) ||
  menuAccess.can(
    actor,
    [
      MENU.PURCHASE_APPROVAL_PROC,
      MENU.PURCHASE_APPROVAL_REORDER,
      MENU.PURCHASE_APPROVAL_PRICE,
      MENU.PURCHASE_PAYMENT_REQUEST,
      MENU.PURCHASE_PAYMENT,
      MENU.PURCHASE_REPORT,
    ],
    ACCESS_METHOD.READ
  );

module.exports = { canReadPrices };
