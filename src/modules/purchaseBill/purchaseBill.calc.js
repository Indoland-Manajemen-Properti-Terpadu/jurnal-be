const { round } = require('../../utils/math');
const { BILL_STATUS, TOTAL_TOLERANCE_AMOUNT, VARIANCE_TYPE } = require('./purchaseBill.constant');

/**
 * What has settled a bill so far: payments, returns applied to it and credit applied to it (advances and
 * the credit of other returns).
 * @param {{paidAmount?: number, returnedAmount?: number, creditAppliedAmount?: number}} bill
 * @returns {number}
 */
const settledAmount = (bill) =>
  round((bill.paidAmount || 0) + (bill.returnedAmount || 0) + (bill.creditAppliedAmount || 0), 2);

/** What the bill still owes the vendor (never below 0). */
const billRemaining = (bill) => Math.max(0, round(bill.finalAmount - settledAmount(bill), 2));

/** Status of a verified bill that follows from what has settled it. */
const billStatusAfterSettlement = (bill) => {
  if (billRemaining(bill) === 0) return BILL_STATUS.PAID;
  return settledAmount(bill) > 0 ? BILL_STATUS.PARTIAL_PAID : BILL_STATUS.VERIFIED;
};

/**
 * The vendor's invoice total against the total worked out for the bill (before the withholding, which the
 * vendor does not see). A difference beyond the rounding tolerance has to be confirmed when verifying.
 * @returns {Array<{type: string, expected: number, actual: number}>} none or one variance
 */
const findTotalVariance = (total, vendorInvoiceTotal) => {
  if (vendorInvoiceTotal === null || vendorInvoiceTotal === undefined) return [];
  if (Math.abs(vendorInvoiceTotal - total) <= TOTAL_TOLERANCE_AMOUNT) return [];
  return [{ type: VARIANCE_TYPE.TOTAL, expected: total, actual: vendorInvoiceTotal }];
};

module.exports = { settledAmount, billRemaining, billStatusAfterSettlement, findTotalVariance };
