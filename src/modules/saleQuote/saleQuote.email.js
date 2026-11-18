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

Terlampir penawaran ${quote.transactionNumber} sebesar Rp ${formatMoney(quote.total, precision)}, berlaku sampai ${moment
      .tz(quote.validUntil, APP_TIMEZONE)
      .format('DD/MM/YYYY')}.
${note ? `\n${note}\n` : ''}
Terima kasih.`,
  };
};

module.exports = { resolveRecipients, buildQuoteEmail };
