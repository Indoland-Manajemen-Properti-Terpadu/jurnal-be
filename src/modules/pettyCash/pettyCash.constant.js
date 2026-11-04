/**
 * Where the money of a fund is kept. Every fund has the cash pocket (`CASH_POCKET`); non-cash pockets
 * (petty cash bank account, e-wallet or prepaid card) are added per fund. All pockets share the fund's
 * single COA account: pockets only split the cash book, so the GL balance of the fund stays = pagu.
 */
const POCKET_TYPE = {
  CASH: 'CASH',
  BANK: 'BANK',
  EWALLET: 'EWALLET',
};

const CASH_POCKET = 'TUNAI';

/**
 * Approval levels of cash counts and reimbursements (top-up). Each level is its own permission
 * (see `APPROVAL_MENU` in `pettyCash.common.js`).
 */
const APPROVAL_LEVEL = {
  FINANCE: 'FINANCE',
  BM: 'BM',
  CF: 'CF',
};

/**
 * Levels in order, chosen by Settings > General `isPropertyManagement` when a document is submitted
 * (and kept on the document, so changing the setting does not affect documents already submitted).
 */
const APPROVAL_FLOWS = {
  PROPERTY_MANAGEMENT: [APPROVAL_LEVEL.BM, APPROVAL_LEVEL.CF],
  DEFAULT: [APPROVAL_LEVEL.FINANCE],
};

const APPROVAL_LEVEL_LABEL = {
  FINANCE: 'Finance',
  BM: 'Building Manager',
  CF: 'Chief Finance',
};

/**
 * Approval levels a SUBMITTED count or reimbursement still waits for, in order (first = current turn);
 * empty once it is no longer SUBMITTED. Pure on purpose: the models use it in their JSON output.
 * @param {Object} doc - plain count or reimbursement
 * @returns {Array<{level: string, label: string}>}
 */
const pendingApproversOf = (doc) => {
  if (doc.status !== 'SUBMITTED') return [];
  const flow = doc.approvalFlow && doc.approvalFlow.length > 0 ? doc.approvalFlow : APPROVAL_FLOWS.PROPERTY_MANAGEMENT;
  const given = (doc.approvals || []).map((a) => a.level);
  return flow.filter((level) => !given.includes(level)).map((level) => ({ level, label: APPROVAL_LEVEL_LABEL[level] }));
};

const FUND_STATUS = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  CLOSED: 'CLOSED',
};

/** Cash book (buku kas kecil) entry types. The cash book tracks the physical cash held by the custodian. */
const CASH_BOOK_TYPE = {
  FUNDING: 'FUNDING',
  PAGU_INCREASE: 'PAGU_INCREASE',
  PAGU_DECREASE: 'PAGU_DECREASE',
  VOUCHER: 'VOUCHER',
  VOUCHER_VOID: 'VOUCHER_VOID',
  VARIANCE_ADJUSTMENT: 'VARIANCE_ADJUSTMENT',
  REPLENISHMENT: 'REPLENISHMENT',
  CLOSE: 'CLOSE',
  // cash advance (kasbon)
  ADVANCE: 'ADVANCE',
  ADVANCE_RETURN: 'ADVANCE_RETURN',
  ADVANCE_EXTRA: 'ADVANCE_EXTRA',
  ADVANCE_RECEIVABLE: 'ADVANCE_RECEIVABLE',
  // moving money between pockets of the same fund (e.g. cash withdrawal from the petty cash bank account)
  POCKET_TRANSFER: 'POCKET_TRANSFER',
};

const DIRECTION = {
  IN: 'IN',
  OUT: 'OUT',
};

const VOUCHER_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  PENDING_REIMBURSE: 'PENDING_REIMBURSE',
  IN_REIMBURSEMENT: 'IN_REIMBURSEMENT',
  REIMBURSED: 'REIMBURSED',
  REJECTED: 'REJECTED',
  VOID: 'VOID',
};

const VOUCHER_SOURCE = {
  DIRECT: 'DIRECT',
  ADVANCE: 'ADVANCE',
};

const REIMBURSEMENT_STATUS = {
  SUBMITTED: 'SUBMITTED',
  APPROVED: 'APPROVED',
  DISBURSED: 'DISBURSED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
};

const COUNT_STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  APPROVED: 'APPROVED',
  SETTLED: 'SETTLED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
};

const VARIANCE_TYPE = {
  BALANCED: 'BALANCED',
  SHORT: 'SHORT',
  OVER: 'OVER',
};

/**
 * Cash advance (kasbon): staff ask for cash first, then upload the receipts.
 * Verification is done by the custodian (physical receipts and leftover cash) and then by Finance.
 */
const ADVANCE_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  DISBURSED: 'DISBURSED',
  SETTLEMENT_SUBMITTED: 'SETTLEMENT_SUBMITTED',
  CUSTODIAN_VERIFIED: 'CUSTODIAN_VERIFIED',
  SETTLED: 'SETTLED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  CONVERTED_TO_RECEIVABLE: 'CONVERTED_TO_RECEIVABLE',
};

/** Approved but not yet handed out: the cash is reserved. */
const ADVANCE_RESERVED_STATUSES = [ADVANCE_STATUS.PENDING_APPROVAL, ADVANCE_STATUS.APPROVED];

/** Cash is in the hands of the requester and not yet accounted for by a voucher. */
const ADVANCE_OUTSTANDING_STATUSES = [
  ADVANCE_STATUS.DISBURSED,
  ADVANCE_STATUS.SETTLEMENT_SUBMITTED,
  ADVANCE_STATUS.CUSTODIAN_VERIFIED,
];

/** Finished advances: listed after the open ones. */
const ADVANCE_FINAL_STATUSES = [
  ADVANCE_STATUS.SETTLED,
  ADVANCE_STATUS.REJECTED,
  ADVANCE_STATUS.CANCELLED,
  ADVANCE_STATUS.CONVERTED_TO_RECEIVABLE,
];

const ATTACHMENT_OWNER = {
  VOUCHER: 'VOUCHER',
  ADVANCE: 'ADVANCE',
};

const DOC_TYPE = {
  VOUCHER: 'PCV',
  REIMBURSEMENT: 'PCR',
  COUNT: 'PCO',
  ADVANCE: 'PCA',
};

/** `sourceType` written on journals created by this module; such journals cannot be created or voided manually. */
const JOURNAL_SOURCE = {
  FUNDING: 'PETTY_CASH_FUNDING',
  PAGU_ADJUSTMENT: 'PETTY_CASH_PAGU_ADJUSTMENT',
  CLOSE: 'PETTY_CASH_CLOSE',
  REIMBURSEMENT: 'PETTY_CASH_REIMBURSEMENT',
  ADVANCE_RECEIVABLE: 'PETTY_CASH_ADVANCE_RECEIVABLE',
};

/** Default account mapping keys (Settings > Pemetaan Akun) required by this module. */
const MAPPING_KEY = {
  VARIANCE: 'petty_cash_variance',
  EMPLOYEE_RECEIVABLE: 'petty_cash_employee_receivable',
};

/** Expense accounts must belong to one of these categories. */
const EXPENSE_CATEGORY_IDS = ['BEB', 'BLN', 'HPP'];

const ERROR_CODE = {
  INSUFFICIENT_BALANCE: 'PETTY_CASH_INSUFFICIENT_BALANCE',
  FUND_NOT_ACTIVE: 'FUND_NOT_ACTIVE',
  PERIOD_LOCKED: 'PERIOD_LOCKED',
  FUTURE_DATE_NOT_ALLOWED: 'FUTURE_DATE_NOT_ALLOWED',
  INVALID_EXPENSE_ACCOUNT: 'INVALID_EXPENSE_ACCOUNT',
  EXPENSE_ACCOUNT_REQUIRED: 'EXPENSE_ACCOUNT_REQUIRED',
  INVALID_BANK_ACCOUNT: 'INVALID_BANK_ACCOUNT',
  INVALID_FUND_ACCOUNT: 'INVALID_FUND_ACCOUNT',
  ATTACHMENT_REQUIRED: 'ATTACHMENT_REQUIRED',
  VOUCHER_NOT_VOIDABLE: 'VOUCHER_NOT_VOIDABLE',
  VOUCHER_NOT_ELIGIBLE: 'VOUCHER_NOT_ELIGIBLE',
  VOUCHER_ALREADY_REIMBURSED: 'VOUCHER_ALREADY_REIMBURSED',
  EMPTY_VOUCHER_SELECTION: 'EMPTY_VOUCHER_SELECTION',
  COUNT_REQUIRED: 'COUNT_REQUIRED',
  COUNT_STALE: 'COUNT_STALE',
  DEFAULT_ACCOUNT_NOT_CONFIGURED: 'DEFAULT_ACCOUNT_NOT_CONFIGURED',
  PENDING_REIMBURSEMENT: 'PETTY_CASH_PENDING_REIMBURSEMENT',
  FUND_HAS_OPEN_ITEMS: 'FUND_HAS_OPEN_ITEMS',
  SOD_VIOLATION: 'SOD_VIOLATION',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  TAX_INVOICE_REQUIRED: 'TAX_INVOICE_REQUIRED',
  UNBALANCED_JOURNAL: 'UNBALANCED_JOURNAL_ERROR',
  ADVANCE_LIMIT_EXCEEDED: 'ADVANCE_LIMIT_EXCEEDED',
  USER_BLOCKED: 'PETTY_CASH_USER_BLOCKED',
  NOT_CUSTODIAN: 'NOT_CUSTODIAN',
  NOT_FOUND: 'NOT_FOUND',
  POCKET_NOT_FOUND: 'POCKET_NOT_FOUND',
  POCKET_INACTIVE: 'POCKET_INACTIVE',
  POCKET_BALANCES_REQUIRED: 'POCKET_BALANCES_REQUIRED',
  APPROVAL_LEVEL_FORBIDDEN: 'APPROVAL_LEVEL_FORBIDDEN',
  REIMBURSEMENT_AMOUNT_CHANGED: 'REIMBURSEMENT_AMOUNT_CHANGED',
};

const DENOMINATIONS = {
  notes: ['100000', '50000', '20000', '10000', '5000', '2000', '1000'],
  coins: ['1000', '500', '200', '100'],
};

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const ATTACHMENT_URL_TTL_SECONDS = 10 * 60;
const ATTACHMENT_DIR = './private-uploads/petty-cash';

const APP_TIMEZONE = 'Asia/Jakarta';

module.exports = {
  APPROVAL_LEVEL,
  APPROVAL_FLOWS,
  APPROVAL_LEVEL_LABEL,
  pendingApproversOf,
  POCKET_TYPE,
  CASH_POCKET,
  FUND_STATUS,
  CASH_BOOK_TYPE,
  DIRECTION,
  VOUCHER_STATUS,
  VOUCHER_SOURCE,
  REIMBURSEMENT_STATUS,
  COUNT_STATUS,
  VARIANCE_TYPE,
  ADVANCE_STATUS,
  ADVANCE_RESERVED_STATUSES,
  ADVANCE_OUTSTANDING_STATUSES,
  ADVANCE_FINAL_STATUSES,
  ATTACHMENT_OWNER,
  DOC_TYPE,
  JOURNAL_SOURCE,
  MAPPING_KEY,
  EXPENSE_CATEGORY_IDS,
  ERROR_CODE,
  DENOMINATIONS,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  ATTACHMENT_MIME_TYPES,
  ATTACHMENT_URL_TTL_SECONDS,
  ATTACHMENT_DIR,
  APP_TIMEZONE,
};
