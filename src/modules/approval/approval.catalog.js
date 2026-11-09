const { MENU, ACCESS_ROLE_DEFAULT } = require('../../constant/roles');

/** How a level is satisfied: one of its roles approves (ANY) or every one of its roles approves (ALL). */
const APPROVAL_MODE = {
  ANY: 'ANY',
  ALL: 'ALL',
};

/**
 * The approval steps that can be configured (Settings > Alur Persetujuan). A feature registers its steps here.
 * - `menuId`: the approval menu of the step. Selecting a role for the step grants it `read` + `update` on this
 *   menu (through `ApprovalGrant`), and the route of the step is guarded by it.
 * - `parentMenuId`: the feature menu, where the approver gets `read` so the document can be opened.
 * - `supportsAmount`: the document has an amount, so a level may apply only from `minAmount`.
 * - `highValueLimitField`: the `GeneralSetting` field that held the amount from which an extra level was needed;
 *   it only seeds the second level of a site's default rule.
 * - `defaultRoles`: names of default roles of the first level when a site has no rule yet; they reproduce who
 *   could approve before the rule existed.
 */
const APPROVAL_STEPS = {
  PURCHASE_REQUEST: {
    key: 'PURCHASE_REQUEST',
    feature: 'PURCHASE',
    label: 'Purchase Request (PR)',
    menuId: MENU.PURCHASE_APPROVAL_PR,
    parentMenuId: MENU.PURCHASE,
    supportsAmount: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER],
  },
  PURCHASE_ORDER: {
    key: 'PURCHASE_ORDER',
    feature: 'PURCHASE',
    label: 'Purchase Order (PO)',
    menuId: MENU.PURCHASE_APPROVAL_PO,
    parentMenuId: MENU.PURCHASE,
    supportsAmount: true,
    highValueLimitField: 'purchaseHighValueLimit',
    defaultRoles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE],
  },
  PURCHASE_PAYMENT: {
    key: 'PURCHASE_PAYMENT',
    feature: 'PURCHASE',
    label: 'Pembayaran Vendor (Payment Voucher)',
    menuId: MENU.PURCHASE_APPROVAL_PAY,
    parentMenuId: MENU.PURCHASE,
    supportsAmount: true,
    highValueLimitField: 'purchaseHighValueLimit',
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT, ACCESS_ROLE_DEFAULT.CHIEF_FINANCE],
  },
};

/** Default role of the extra level that applies from a high amount. */
const HIGH_VALUE_DEFAULT_ROLES = [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE];

const getStep = (key) => APPROVAL_STEPS[key] || null;

module.exports = { APPROVAL_MODE, APPROVAL_STEPS, HIGH_VALUE_DEFAULT_ROLES, getStep };
