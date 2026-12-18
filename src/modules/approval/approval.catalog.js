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
 * - `includeCustomHolders`: false for a new approval step with no previous menu-based approvers.
 */
const APPROVAL_STEPS = {
  SALES_RETURN: {
    key: 'SALES_RETURN',
    feature: 'SALES',
    label: 'Retur Penjualan / Nota Kredit',
    menuId: MENU.SALES_RETURN_APPROVAL,
    parentMenuId: MENU.SALES_RETURN,
    supportsAmount: true,
    includeCustomHolders: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT],
  },
  BUDGET: {
    key: 'BUDGET',
    feature: 'BUDGET',
    label: 'Persetujuan anggaran tahunan dan revisi',
    menuId: MENU.BUDGET_APPROVAL,
    parentMenuId: MENU.BUDGET,
    supportsAmount: false,
    includeCustomHolders: false,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_REQUEST_VERIFY: {
    key: 'PURCHASE_REQUEST_VERIFY',
    feature: 'PURCHASE',
    label: 'Verifikasi Permintaan Pembelian (FPPBJ)',
    menuId: MENU.PURCHASE_FPPBJ_VERIFY,
    parentMenuId: MENU.PURCHASE_FPPBJ,
    supportsAmount: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT, ACCESS_ROLE_DEFAULT.PAY_CLERK],
  },
  PURCHASE_PROCUREMENT: {
    key: 'PURCHASE_PROCUREMENT',
    feature: 'PURCHASE',
    label: 'Pengadaan (pemenang bidding / vendor tunggal)',
    menuId: MENU.PURCHASE_APPROVAL_PROC,
    parentMenuId: MENU.PURCHASE,
    // the amount is the total of the winning quotation
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_REORDER: {
    key: 'PURCHASE_REORDER',
    feature: 'PURCHASE',
    label: 'Pesan Ulang PO/SPK',
    menuId: MENU.PURCHASE_APPROVAL_REORDER,
    includeCustomHolders: false,
    parentMenuId: MENU.PURCHASE,
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_PRICE_CHANGE: {
    key: 'PURCHASE_PRICE_CHANGE',
    feature: 'PURCHASE',
    label: 'Perubahan Harga PO/SPK',
    menuId: MENU.PURCHASE_APPROVAL_PRICE,
    includeCustomHolders: false,
    parentMenuId: MENU.PURCHASE,
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_DP_WAIVER: {
    key: 'PURCHASE_DP_WAIVER',
    feature: 'PURCHASE',
    label: 'Pembatalan Uang Muka PO/SPK',
    menuId: MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL,
    parentMenuId: MENU.PURCHASE,
    includeCustomHolders: false,
    supportsAmount: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE],
  },
  PURCHASE_RECEIPT_SERVICE: {
    key: 'PURCHASE_RECEIPT_SERVICE',
    feature: 'PURCHASE',
    label: 'Berita Acara Pekerjaan Jasa (BAPP)',
    menuId: MENU.PURCHASE_APPROVAL_BAPP,
    parentMenuId: MENU.PURCHASE_RECEIPT,
    // the amount is the value of the accepted work
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_PAYMENT: {
    key: 'PURCHASE_PAYMENT',
    feature: 'PURCHASE',
    label: 'Payment Request (uang muka / pelunasan faktur)',
    menuId: MENU.PURCHASE_APPROVAL_PAY,
    parentMenuId: MENU.PURCHASE_PAYMENT_REQUEST,
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  PURCHASE_PAYMENT_VOUCHER: {
    key: 'PURCHASE_PAYMENT_VOUCHER',
    feature: 'PURCHASE',
    label: 'Payment Voucher sebelum diterbitkan',
    menuId: MENU.PURCHASE_APPROVAL_PV,
    parentMenuId: MENU.PURCHASE_PAYMENT,
    supportsAmount: true,
    includeCustomHolders: false,
    optional: true,
    defaultEnabled: false,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  ASSET_WRITE_OFF: {
    key: 'ASSET_WRITE_OFF',
    feature: 'ASSET',
    label: 'Berita Acara Aset (Pelepasan / Penghapusan)',
    menuId: MENU.ASSET_WRITE_OFF_APPROVAL,
    parentMenuId: MENU.ASSET,
    // the amount is the book value that is written off
    supportsAmount: true,
    defaultLevels: [
      { name: 'Chief Finance', roles: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE] },
      { name: 'Building Manager', roles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
    ],
  },
  STOCK_TRANSFER: {
    key: 'STOCK_TRANSFER',
    feature: 'STOCK',
    label: 'Pindah Barang antar gudang',
    menuId: MENU.STOCK_TRANSFER_APPROVAL,
    parentMenuId: MENU.STOCK_TRANSFER,
    supportsAmount: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.BUILDING_MANAGER],
  },
  EXPENSE: {
    key: 'EXPENSE',
    feature: 'EXPENSE',
    label: 'Biaya (sebelum dibukukan)',
    menuId: MENU.EXPENSE_APPROVAL,
    parentMenuId: MENU.EXPENSE,
    supportsAmount: false,
    enabled: true,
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
  PETTY_CASH_VOUCHER_VERIFY: {
    key: 'PETTY_CASH_VOUCHER_VERIFY',
    feature: 'PETTY_CASH',
    label: 'Verifikasi Voucher Kas Kecil (Finance)',
    menuId: MENU.PETTY_CASH_VOUCHER_VERIFY,
    parentMenuId: MENU.PETTY_CASH,
    supportsAmount: false,
    defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT],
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
