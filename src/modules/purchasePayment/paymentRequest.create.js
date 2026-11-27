const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');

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

module.exports = { assertCreateUpload };
