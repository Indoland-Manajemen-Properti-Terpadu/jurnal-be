const BILL_STATUS = {
  DRAFT: 'DRAFT',
  VERIFIED: 'VERIFIED',
  PARTIAL_PAID: 'PARTIAL_PAID',
  PAID: 'PAID',
  VOID: 'VOID',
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

/** Where a credit that settles a bill comes from. */
const CREDIT_SOURCE = {
  ADVANCE: 'ADVANCE',
  RETURN: 'RETURN',
};

module.exports = {
  BILL_STATUS,
  BILL_EDITABLE_STATUSES,
  BILL_PAYABLE_STATUSES,
  PRICE_TOLERANCE_PERCENT,
  TOTAL_TOLERANCE_AMOUNT,
  VARIANCE_TYPE,
  CREDIT_SOURCE,
};
