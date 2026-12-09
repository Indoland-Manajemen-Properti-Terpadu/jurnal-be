const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./sidebarBadge.controller');

const router = express.Router();

const badgeMenus = [
  MENU.SETTING_APPROVAL,
  MENU.ASSET_WRITE_OFF_APPROVAL,
  MENU.EXPENSE,
  MENU.EXPENSE_APPROVAL,
  MENU.PURCHASE_PAYMENT_REQUEST,
  MENU.PURCHASE_PAYMENT,
  MENU.BUDGET,
  MENU.BUDGET_APPROVAL,
  MENU.STOCK,
  MENU.STOCK_TRANSFER_APPROVAL,
  MENU.STOCK_OPNAME_APPROVAL,
  MENU.SALES,
  MENU.PURCHASE_FPPBJ_VERIFY,
  MENU.PURCHASE_APPROVAL_PROC,
  MENU.PURCHASE,
  MENU.PURCHASE_APPROVAL_REORDER,
  MENU.PURCHASE_APPROVAL_PRICE,
  MENU.PURCHASE_APPROVAL_BAPP,
  MENU.PURCHASE_APPROVAL_PAY,
  MENU.PETTY_CASH_APPROVAL_COUNT,
  MENU.PETTY_CASH_APPROVAL_RMB,
  MENU.PETTY_CASH_APPROVAL_VCH,
  MENU.PETTY_CASH_APPROVAL_ADV,
];

// The endpoint is available to users with at least one badge-related menu. Each count is
// independently filtered by the user's existing module and action rights in the service.
router.get('/', auth(), menuAccess.any(badgeMenus, ACCESS_METHOD.READ), controller.getSidebarBadgeCounts);

module.exports = router;
