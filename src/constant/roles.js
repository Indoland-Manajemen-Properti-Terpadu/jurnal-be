/**
 * Every menu listed here is a permission that the API enforces (`menuAccess(MENU.X, ACCESS_METHOD.Y)`).
 * A new feature that is not covered by an existing menu MUST add one here and in
 * `src/models/migrations/menu.migration.js` (see "Permissions" in CLAUDE.md).
 */
const MENU = {
  GENLEDGER: 'JP-GL',
  GENLEDGER_BB: 'JP-GL-BB',
  SALES: 'JP-SALES',
  PRODUCT: 'JP-PRDCT',
  CONTACT: 'JP-CNTCT',
  SETTING: 'JP-SETT',
  SETTING_USER: 'JP-SETT-UM',
  // id kept as `JP-SETT-CT` so existing permission data keeps working
  SETTING_ROLE: 'JP-SETT-CT',
  SETTING_APPROVAL: 'JP-SETT-AS',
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
};

module.exports = { MENU, ACCESS_METHOD, ACCESS_ROLE_DEFAULT };
