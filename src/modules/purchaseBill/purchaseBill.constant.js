const BILL_STATUS = {
  DRAFT: 'DRAFT',
  VERIFIED: 'VERIFIED',
  PARTIAL_PAID: 'PARTIAL_PAID',
  PAID: 'PAID',
  VOID: 'VOID',
};

const BILL_STATUS_LABEL = {
  [BILL_STATUS.DRAFT]: 'Draf',
  [BILL_STATUS.VERIFIED]: 'Belum dibayar',
  [BILL_STATUS.PARTIAL_PAID]: 'Dibayar sebagian',
  [BILL_STATUS.PAID]: 'Lunas',
  [BILL_STATUS.VOID]: 'Dibatalkan',
};

/** What a bill document is: a vendor bill, or the release of the retention of an order (pelepasan retensi). */
const BILL_KIND = {
  BILL: 'BILL',
  RETENTION_RELEASE: 'RETENTION_RELEASE',
};

/** `biaya` uses the bill's payable, payment-request and voucher flow without becoming an order invoice. */
const BILL_TYPE = {
  INVOICE: 'faktur',
  EXPENSE: 'biaya',
};

const EXPENSE_STAGE = {
  DRAFT: 'DRAFT',
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  RETURNED: 'RETURNED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REJECTED: 'REJECTED',
  POSTED: 'POSTED',
  CANCELLED: 'CANCELLED',
};

/**
 * Where the lines of a bill come from:
 *   RECEIPT  goods receipts / service acceptances (FPB/BAPP) of one vendor with the same payment term (3-way match);
 *   ORDER    orders that are not received with a FPB/BAPP (2-way match against the order);
 *   MANUAL   no order at all (utilities, rent, recurring services): lines are typed, nothing is matched.
 */
const BILL_SOURCE = {
  RECEIPT: 'RECEIPT',
  ORDER: 'ORDER',
  MANUAL: 'MANUAL',
};

/** What the payables screen shows: not due, overdue, paid or cancelled. */
const BILL_DISPLAY_STATUS = {
  DRAFT: 'DRAFT',
  UNPAID: 'UNPAID',
  OVERDUE: 'OVERDUE',
  PAID: 'PAID',
  VOID: 'VOID',
};

const BILL_DISPLAY_STATUS_LABEL = {
  [BILL_DISPLAY_STATUS.DRAFT]: 'Draf',
  [BILL_DISPLAY_STATUS.UNPAID]: 'Belum dibayar',
  [BILL_DISPLAY_STATUS.OVERDUE]: 'Jatuh tempo',
  [BILL_DISPLAY_STATUS.PAID]: 'Lunas',
  [BILL_DISPLAY_STATUS.VOID]: 'Dibatalkan',
};

/** A bill can be edited and verified only while it is a draft. */
const BILL_EDITABLE_STATUSES = [BILL_STATUS.DRAFT];

/** A bill can be paid in these statuses (it is verified and still owes money). */
const BILL_PAYABLE_STATUSES = [BILL_STATUS.VERIFIED, BILL_STATUS.PARTIAL_PAID];

/**
 * A bill price may differ from the PO price by this percentage without AP having to confirm the difference
 * when verifying. 0: every difference must be confirmed.
 */
const PRICE_TOLERANCE_PERCENT = 0;

/** The vendor's invoice total may differ from the worked out total by this amount (rounding on their side). */
const TOTAL_TOLERANCE_AMOUNT = 1;

const VARIANCE_TYPE = {
  PRICE: 'PRICE',
  TOTAL: 'TOTAL',
};

/** Where a credit that settles a bill comes from: a paid down payment request, or the credit of a return. */
const CREDIT_SOURCE = {
  ADVANCE: 'ADVANCE',
  RETURN: 'RETURN',
};

/**
 * What an attachment of a bill is. A bill keeps one active vendor invoice and one active tax invoice (a new upload
 * of that kind replaces the old one); `OTHER` attachments are only added.
 */
const ATTACHMENT_KIND = {
  VENDOR_INVOICE: 'VENDOR_INVOICE',
  TAX_INVOICE: 'TAX_INVOICE',
  OTHER: 'OTHER',
};

const ATTACHMENT_KIND_LABEL = {
  [ATTACHMENT_KIND.VENDOR_INVOICE]: 'Invoice vendor',
  [ATTACHMENT_KIND.TAX_INVOICE]: 'Faktur pajak',
  [ATTACHMENT_KIND.OTHER]: 'Lampiran lain',
};

/** Kinds that keep one active file each. */
const SINGLE_ATTACHMENT_KINDS = [ATTACHMENT_KIND.VENDOR_INVOICE, ATTACHMENT_KIND.TAX_INVOICE];

module.exports = {
  BILL_KIND,
  BILL_TYPE,
  EXPENSE_STAGE,
  BILL_STATUS,
  BILL_STATUS_LABEL,
  BILL_SOURCE,
  BILL_DISPLAY_STATUS,
  BILL_DISPLAY_STATUS_LABEL,
  BILL_EDITABLE_STATUSES,
  BILL_PAYABLE_STATUSES,
  PRICE_TOLERANCE_PERCENT,
  TOTAL_TOLERANCE_AMOUNT,
  VARIANCE_TYPE,
  CREDIT_SOURCE,
  ATTACHMENT_KIND,
  ATTACHMENT_KIND_LABEL,
  SINGLE_ATTACHMENT_KINDS,
};
