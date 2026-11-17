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
 * - `defaultLevels`: instead of `defaultRoles`, several default levels `{ name, roles, legacyMenuIds }`; custom roles
 *   that hold `update` on a `legacyMenuIds` menu join that level (the menu was the approval right before the rule).
 * - `legacyMenuIds`: with `defaultRoles`, menus whose custom role holders join the first level.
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
  ASSET_WRITE_OFF: {
    key: 'ASSET_WRITE_OFF',
    feature: 'ASSET',
    label: 'Berita Acara Aset (Pelepasan / Penghapusan)',
    menuId: MENU.ASSET_WRITE_OFF_APPROVAL,
    parentMenuId: MENU.ASSET,
    // the amount is the book value that is written off
    supportsAmount: true,
    defaultRoles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE],
  },
  PETTY_CASH_COUNT: {
    key: 'PETTY_CASH_COUNT',
    feature: 'PETTY_CASH',
    label: 'Opname Kas Kecil',
    menuId: MENU.PETTY_CASH_APPROVAL_COUNT,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: false,
    defaultLevels: [
      {
        name: 'Building Manager',
        roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER],
        legacyMenuIds: [MENU.PETTY_CASH_APPROVAL_BM],
      },
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE], legacyMenuIds: [MENU.PETTY_CASH_APPROVAL_CF] },
    ],
  },
  PETTY_CASH_REIMBURSEMENT: {
    key: 'PETTY_CASH_REIMBURSEMENT',
    feature: 'PETTY_CASH',
    label: 'Reimbursement Kas Kecil',
    menuId: MENU.PETTY_CASH_APPROVAL_RMB,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: false,
    defaultLevels: [
      {
        name: 'Building Manager',
        roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER],
        legacyMenuIds: [MENU.PETTY_CASH_APPROVAL_BM],
      },
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE], legacyMenuIds: [MENU.PETTY_CASH_APPROVAL_CF] },
    ],
  },
  PETTY_CASH_VOUCHER: {
    key: 'PETTY_CASH_VOUCHER',
    feature: 'PETTY_CASH',
    label: 'Voucher Kas Kecil',
    menuId: MENU.PETTY_CASH_APPROVAL_VCH,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: true,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT],
    legacyMenuIds: [MENU.PETTY_CASH_APPROVAL],
  },
  PETTY_CASH_ADVANCE: {
    key: 'PETTY_CASH_ADVANCE',
    feature: 'PETTY_CASH',
    label: 'Pengajuan Kasbon',
    menuId: MENU.PETTY_CASH_APPROVAL_ADV,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: true,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT],
    legacyMenuIds: [MENU.PETTY_CASH_APPROVAL],
  },
  PETTY_CASH_ADVANCE_VERIFY: {
    key: 'PETTY_CASH_ADVANCE_VERIFY',
    feature: 'PETTY_CASH',
    label: 'Verifikasi Pertanggungjawaban Kasbon (Finance)',
    menuId: MENU.PETTY_CASH_APPROVAL_ADV_VERIFY,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: true,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT],
    legacyMenuIds: [MENU.PETTY_CASH_APPROVAL],
  },
};

/**
 * Default levels of the petty cash count and reimbursement steps for a site that was not a property management
 * business (Finance approved alone). Used once, when the old setting `isPropertyManagement = false` is migrated.
 */
const FINANCE_ONLY_LEVELS = [
  { name: 'Finance', roles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT], legacyMenuIds: [MENU.PETTY_CASH_APPROVAL] },
];

/** Default role of the extra level that applies from a high amount. */
const HIGH_VALUE_DEFAULT_ROLES = [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE];

const getStep = (key) => APPROVAL_STEPS[key] || null;

module.exports = { APPROVAL_MODE, APPROVAL_STEPS, HIGH_VALUE_DEFAULT_ROLES, FINANCE_ONLY_LEVELS, getStep };
