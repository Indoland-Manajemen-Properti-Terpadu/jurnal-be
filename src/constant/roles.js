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
  GENLEDGER_CF: 'JP-GL-CF',
  AR_AGING: 'JP-GL-AR-AGING',
  AP_AGING: 'JP-GL-AP-AGING',
  // lock period and book closing (tutup buku); separate from the journal rights because closing is high risk
  PERIOD_CLOSING: 'JP-GL-PC',
  SALES: 'JP-SALES',
  SALES_OVERVIEW: 'JP-SALES-OVERVIEW',
  SALES_QUOTE: 'JP-SALES-QUOTE',
  SALES_ORDER: 'JP-SALES-ORDER',
  SALES_RETURN: 'JP-SALES-RETURN',
  SALES_RETURN_APPROVAL: 'JP-SALES-RETURN-APPROVAL',
  SALES_REPORT: 'JP-SALES-RPT',
  PRODUCT: 'JP-PRDCT',
  CONTACT: 'JP-CNTCT',
  SETTING: 'JP-SETT',
  SETTING_TRANSACTION_RESET: 'JP-SETT-RESET',
  SETTING_SITE_RESET: 'JP-SETT-SITE-RESET',
  SETTING_CASH_FLOW: 'JP-SETT-CF',
  SETTING_USER: 'JP-SETT-UM',
  // id kept as `JP-SETT-CT` so existing permission data keeps working
  SETTING_ROLE: 'JP-SETT-CT',
  SETTING_APPROVAL: 'JP-SETT-AS',
  // who approves each approval step (roles, any/all); `JP-SETT-AS` above is the pending changes screen
  SETTING_APPROVAL_FLOW: 'JP-SETT-AF',
  // manage sites (tenants); also limited to `config.siteManagerEmails` while the feature is in limited rollout
  SETTING_SITE: 'JP-SETT-SITE',
  // departments (master data) chosen on purchase requests
  SETTING_DEPARTMENT: 'JP-SETT-DEPT',
  // company identity (name, address, NPWP, logo) printed on documents
  SETTING_COMPANY: 'JP-SETT-COMPANY',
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
  PETTY_CASH_VOUCHER_VERIFY: 'JP-PC-VFV',
  PETTY_CASH_VOUCHER_CORRECT: 'JP-PC-COR',
  // procurement (quotations, winner), purchase / work orders (PO/SPK) and vendor bills
  PURCHASE: 'JP-PURCH',
  // purchase request (FPPBJ): any staff member can request; they see only their own requests
  PURCHASE_FPPBJ: 'JP-PURCH-FPPBJ',
  // verification approval rights come from Settings > Alur Persetujuan; delete may be granted separately
  PURCHASE_FPPBJ_VERIFY: 'JP-PURCH-FPPBJ-VER',
  // goods receipt (FPB) and service acceptance (BAPP): warehouse / service PIC
  PURCHASE_RECEIPT: 'JP-PURCH-RCV',
  PURCHASE_RETURN: 'JP-PURCH-RET',
  // payment request (down payment or bill settlement), approved before a voucher can pay it
  PURCHASE_PAYMENT_REQUEST: 'JP-PURCH-PAYREQ',
  PURCHASE_ADVANCE_CANCEL: 'JP-PURCH-DP-CAN',
  PURCHASE_ADVANCE_CANCEL_APPROVAL: 'JP-PURCH-APR-DP-CAN',
  // payment voucher (cashier): pays approved payment requests
  PURCHASE_PAYMENT: 'JP-PURCH-PAY',
  // per document approval menus: the roles come from Settings > Alur Persetujuan, not from the role matrix
  PURCHASE_APPROVAL_REORDER: 'JP-PURCH-APR-REORDER',
  PURCHASE_APPROVAL_PROC: 'JP-PURCH-APR-PROC',
  PURCHASE_APPROVAL_BAPP: 'JP-PURCH-APR-BAPP',
  PURCHASE_APPROVAL_PAY: 'JP-PURCH-APR-PAY',
  PURCHASE_APPROVAL_PV: 'JP-PURCH-APR-PV',
  PURCHASE_APPROVAL_PRICE: 'JP-PURCH-APR-PRICE',
  // releasing the retention of an order after its maintenance period (pays out money held back from the vendor)
  PURCHASE_RETENTION_RELEASE: 'JP-PURCH-RETREL',
  PURCHASE_REPORT: 'JP-PURCH-RPT',
  ASSET: 'JP-ASSET',
  // submitting an asset release report (berita acara: sold, scrapped, fully depreciated, damaged, lost); the Asset right to
  // change an asset does not give it. Approving has its own menu below
  ASSET_WRITE_OFF: 'JP-ASSET-WO',
  // approval of an asset write-off report (berita acara rusak berat / hilang); who approves is set in Settings > Alur Persetujuan
  ASSET_WRITE_OFF_APPROVAL: 'JP-ASSET-APR-WO',
  // stock and warehouses; sub menus (stock card, transfer, adjustment, opname) are added with their routes
  STOCK: 'JP-STOCK',
  // Mutasi Stok page: stock balances and the movement history (read only); transfers between warehouses have their own menu
  STOCK_CARD: 'JP-STOCK-CARD',
  // moving stock between warehouses (Pindah barang): create, read, and void (delete)
  STOCK_OPENING: 'JP-STOCK-OPEN',
  STOCK_OPENING_APPROVAL: 'JP-STOCK-OPEN-APR',
  STOCK_TRANSFER: 'JP-STOCK-TRF',
  // approving or rejecting a transfer between warehouses; who approves is set in Settings > Alur Persetujuan
  STOCK_TRANSFER_APPROVAL: 'JP-STOCK-TRF-APR',
  // Stok Opname, in three rights so the count stays blind: counting and creating (the Gudang role), reviewing with the
  // books and the values (accounting), and approving (Building Manager)
  STOCK_OPNAME: 'JP-STOCK-OPN',
  STOCK_OPNAME_REVIEW: 'JP-STOCK-OPN-REV',
  STOCK_OPNAME_APPROVAL: 'JP-STOCK-OPN-APR',
  // seeing the value of stock (average cost, stock value, movement value, prices) in Gudang, Mutasi Stok and Produk;
  // a role without it counts and moves stock but does not see money
  STOCK_VALUE: 'JP-STOCK-VAL',
  EXPENSE: 'JP-EXP',
  // paying an expense that was recorded as "pay later": the money leaves cash/bank
  EXPENSE_PAYMENT: 'JP-EXP-PAY',
  // approving or rejecting an expense before it is booked; who approves is set in Settings > Alur Persetujuan
  EXPENSE_APPROVAL: 'JP-EXP-APR',
  // expense report per category and period
  EXPENSE_REPORT: 'JP-EXP-RPT',
  BUDGET: 'JP-BUDGET',
  BUDGET_APPROVAL: 'JP-BUDGET-APR',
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
