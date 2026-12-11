const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { BILL_TYPE } = require('../purchaseBill/purchaseBill.constant');

/** A non-supplier contact may receive payment only for expense bills. */
const isExpenseOnlyRecipient = (vendorId, items) => {
  const matching = items.filter((item) => String(item.vendor) === String(vendorId));
  return matching.length > 0 && matching.every((item) => item.type === BILL_TYPE.EXPENSE);
};

/** Multipart creation is the one-request path for a DP and its proforma invoice. */
const assertCreateUpload = (isMultipart, kind, files = []) => {
  if (!isMultipart) return;
  if (kind !== PAYMENT_REQUEST_KIND.DP) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah saat membuat payment request hanya tersedia untuk DP');
  }
  if (files.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah invoice proforma vendor pada field attachments');
  }
};

module.exports = { assertCreateUpload, isExpenseOnlyRecipient };
