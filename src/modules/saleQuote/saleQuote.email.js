const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';

/**
 * Recipients of a quote email: the first list that holds an address (explicit, then saved on the quote, then the
 * customer's), cleaned of blanks and duplicates. Pure (no mongoose).
 * @param {...(string[]|null|undefined)} lists
 * @returns {string[]}
 */
const resolveRecipients = (...lists) => {
  const clean = (list) => [
    ...new Set(
      (list || [])
        .map((email) =>
          String(email || '')
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    ),
  ];
  const found = lists.map(clean).find((list) => list.length > 0);
  return found || [];
};

/**
 * Subject and text of the email that carries the quote PDF.
 * @param {{quote: {transactionNumber: string, validUntil: Date, total: number}, customerName?: string,
 *   precision: number, message?: string}} params
 */
const buildQuoteEmail = ({ quote, customerName, precision, message }) => {
  const note = (message || '').trim();
  return {
    subject: `Penawaran ${quote.transactionNumber}`,
    text: `Yth. ${customerName || 'Pelanggan'},

Terlampir penawaran ${quote.transactionNumber} sebesar Rp ${formatMoney(
      quote.finalAmount ?? quote.total,
      precision
    )}, berlaku sampai ${moment.tz(quote.validUntil, APP_TIMEZONE).format('DD/MM/YYYY')}.
${note ? `\n${note}\n` : ''}
Terima kasih.`,
  };
};

/** Least pause between two emails of the same quote, so a click cannot be repeated into a mail flood. */
const RESEND_MIN_SECONDS = 30;

/** Seconds still to wait before the quote may be emailed again (0: now). */
const resendWaitSeconds = (lastEmailedAt, now = new Date()) => {
  if (!lastEmailedAt) return 0;
  const passed = (now.getTime() - new Date(lastEmailedAt).getTime()) / 1000;
  return Math.max(0, Math.ceil(RESEND_MIN_SECONDS - passed));
};

/**
 * HTTP status for an email that could not be sent: a rejected recipient is something the caller can fix (400); the mail
 * server being unreachable or refusing is a bad gateway (502).
 */
const emailFailureStatus = (error) => {
  const rejected = error && ((error.rejected && error.rejected.length > 0) || error.code === 'EENVELOPE');
  return rejected ? 400 : 502;
};

module.exports = { resolveRecipients, buildQuoteEmail, RESEND_MIN_SECONDS, resendWaitSeconds, emailFailureStatus };
