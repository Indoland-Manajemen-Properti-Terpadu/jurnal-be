/**
 * Plain-language reason why an invoice email was not sent, for the `emailError` of the API response.
 * Pure (no mongoose) so it can be unit tested. Our own ApiErrors already carry a readable message; nodemailer errors
 * are translated by their code so the user sees the real cause instead of a generic "check the customer's email".
 * @param {Error & {code?: string, responseCode?: number, rejected?: string[], isOperational?: boolean}} error
 * @returns {string}
 */
const describeEmailError = (error) => {
  if (!error) return 'Email gagal dikirim';
  if (error.isOperational || error.statusCode) return error.message;

  const code = error.code || '';
  if (code === 'EAUTH') {
    return 'Login ke server email (SMTP) gagal. Periksa username dan password SMTP di konfigurasi server.';
  }
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'EDNS', 'ENOTFOUND', 'ECONNRESET'].includes(code)) {
    return 'Server email (SMTP) tidak dapat dihubungi. Coba lagi nanti atau periksa konfigurasi SMTP.';
  }
  if (code === 'EENVELOPE' || (error.rejected && error.rejected.length > 0)) {
    const rejected = (error.rejected || []).join(', ');
    return `Alamat email penerima ditolak server email${rejected ? `: ${rejected}` : ''}.`;
  }
  if (error.responseCode >= 500) {
    return `Server email menolak pengiriman (${error.responseCode}): ${error.response || error.message}`;
  }
  return `Email gagal dikirim: ${error.message}`;
};

module.exports = { describeEmailError };
