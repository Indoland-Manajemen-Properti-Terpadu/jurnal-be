/**
 * Every menu listed here is a permission that the API enforces (`menuAccess(MENU.X, ACCESS_METHOD.Y)`).
 * A new feature that is not covered by an existing menu MUST add one here and in
 * `src/models/migrations/menu.migration.js` (see "Permissions" in CLAUDE.md).
 */
const MENU = {
  GENLEDGER: 'JP-GL',
  GENLEDGER_BB: 'JP-GL-BB',
  GENLEDGER_PL: 'JP-GL-PL',
  GENLEDGER_TB: 'JP-GL-TB',
  GENLEDGER_EC: 'JP-GL-EC',
  // lock period and book closing (tutup buku); separate from the journal rights because closing is high risk
  PERIOD_CLOSING: 'JP-GL-PC',
  // links a bank account to the Mutasibank aggregator and pulls its statements (holds e-banking credentials, so separate)
  BANK_CONNECTION: 'JP-GL-BC',
  SALES: 'JP-SALES',
  PRODUCT: 'JP-PRDCT',
  CONTACT: 'JP-CNTCT',
  SETTING: 'JP-SETT',
  SETTING_USER: 'JP-SETT-UM',
  // id kept as `JP-SETT-CT` so existing permission data keeps working
  SETTING_ROLE: 'JP-SETT-CT',
  SETTING_APPROVAL: 'JP-SETT-AS',
  // who approves each approval step (roles, any/all); `JP-SETT-AS` above is the pending changes screen
  SETTING_APPROVAL_FLOW: 'JP-SETT-AF',
  // manage sites (tenants); also limited to `config.siteManagerEmails` while the feature is in limited rollout
  SETTING_SITE: 'JP-SETT-SITE',
  PETTY_CASH: 'JP-PC',
  PETTY_CASH_VOUCHER: 'JP-PC-VCH',
  PETTY_CASH_COUNT: 'JP-PC-CNT',
  PETTY_CASH_REIMBURSEMENT: 'JP-PC-RMB',
  PETTY_CASH_ADVANCE: 'JP-PC-ADV',
  PETTY_CASH_CUSTODIAN: 'JP-PC-CST',
  PETTY_CASH_APPROVAL: 'JP-PC-APR',
  PETTY_CASH_DISBURSE: 'JP-PC-DSB',
  PETTY_CASH_ADVANCE_CONTROL: 'JP-PC-CTL',
  PETTY_CASH_APPROVAL_BM: 'JP-PC-APR-BM',
  PETTY_CASH_APPROVAL_CF: 'JP-PC-APR-CF',
  // per document approval menus: the roles come from Settings > Alur Persetujuan, not from the role matrix
  PETTY_CASH_APPROVAL_COUNT: 'JP-PC-APR-CNT',
  PETTY_CASH_APPROVAL_RMB: 'JP-PC-APR-RMB',
  PETTY_CASH_APPROVAL_VCH: 'JP-PC-APR-VCH',
  PETTY_CASH_APPROVAL_ADV: 'JP-PC-APR-ADV',
  PETTY_CASH_APPROVAL_ADV_VERIFY: 'JP-PC-APR-AVF',
  PURCHASE: 'JP-PURCH',
  PURCHASE_PAYMENT: 'JP-PURCH-PAY',
  PURCHASE_APPROVAL_PR: 'JP-PURCH-APR-PR',
  PURCHASE_APPROVAL_PO: 'JP-PURCH-APR-PO',
  PURCHASE_APPROVAL_PAY: 'JP-PURCH-APR-PAY',
  PURCHASE_REPORT: 'JP-PURCH-RPT',
  ASSET: 'JP-ASSET',
};

const ACCESS_METHOD = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  READ: 'read',
};

const ACCESS_ROLE_DEFAULT = {
  SUPERADMIN: 'Super Admin',
  ADMIN: 'Admin',
  ACCOUNTANT: 'Accountant',
  BANKER: 'Banker',
  REC_CLERK: 'Receivable Clerk',
  PAY_CLERK: 'Payable Clerk',
  EXP_CLERK: 'Expenditure Clerk',
  WAREHOUSING: 'Warehousing',
  PRODUCTION: 'Production',
  BUILDING_MANAGER: 'Building Manager',
  CHIEF_FINANCE: 'Chief Finance',
};

module.exports = { MENU, ACCESS_METHOD, ACCESS_ROLE_DEFAULT };
