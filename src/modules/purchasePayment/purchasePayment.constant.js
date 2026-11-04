const PAYMENT_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  REJECTED: 'REJECTED',
  VOID: 'VOID',
};

/** `BILL` pays verified bills; `ADVANCE` pays the vendor before there is a bill (uang muka pembelian). */
const PAYMENT_TYPE = {
  BILL: 'BILL',
  ADVANCE: 'ADVANCE',
};

/** A voucher can be edited and sent (again) to approval only in these statuses. */
const PAYMENT_EDITABLE_STATUSES = [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.REJECTED];

/** A voucher in one of these statuses still holds part of the remaining amount of its bills. */
const PAYMENT_RESERVING_STATUSES = [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.PENDING_APPROVAL, PAYMENT_STATUS.APPROVED];

/** A voucher can be voided in every status but void; a paid one reverses its journal. */
const PAYMENT_VOIDABLE_STATUSES = [
  PAYMENT_STATUS.DRAFT,
  PAYMENT_STATUS.PENDING_APPROVAL,
  PAYMENT_STATUS.APPROVED,
  PAYMENT_STATUS.REJECTED,
  PAYMENT_STATUS.PAID,
];

module.exports = {
  PAYMENT_TYPE,
  PAYMENT_STATUS,
  PAYMENT_EDITABLE_STATUSES,
  PAYMENT_RESERVING_STATUSES,
  PAYMENT_VOIDABLE_STATUSES,
};
