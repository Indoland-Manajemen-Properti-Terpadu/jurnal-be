const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');

/** Refuse before anything changes when the server cannot send mail. `config` is read when called, not at import. */
const assertEmailConfigured = () => {
  // eslint-disable-next-line global-require
  const config = require('../../config/config');
  if (!(config.email && config.email.smtp && config.email.smtp.host)) {
    throw new ApiError(
      httpStatus.SERVICE_UNAVAILABLE,
      'Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.'
    );
  }
};

module.exports = { assertEmailConfigured };
