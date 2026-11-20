/**
 * Pure helpers of the email that sends a purchase order (PO) or work order (SPK) to the vendor (no mongoose, unit
 * tested). The PDF of the order is attached by the service.
 */
const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Addresses from a list or a comma / semicolon separated text, trimmed, lower case and without duplicates.
 * @param {string|string[]|null|undefined} value
 * @returns {string[]}
 */
const parseEmails = (value) => [
  ...new Set(
    []
      .concat(value || [])
      .flatMap((entry) => String(entry || '').split(/[,;]/))
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  ),
];

/** Addresses that are not valid emails. */
const invalidEmails = (emails) => emails.filter((email) => !EMAIL_PATTERN.test(email));

/**
 * Who the order is sent to: the addresses given, else the vendor's emails. The CC leaves out the addresses that
 * already receive it.
 * @returns {{ to: string[], cc: string[] }}
 */
const resolveOrderRecipients = ({ to, cc, vendorEmails }) => {
  const recipients = parseEmails(to).length ? parseEmails(to) : parseEmails(vendorEmails);
  return { to: recipients, cc: parseEmails(cc).filter((email) => !recipients.includes(email)) };
};

/**
 * Subject and text of the email.
 * @param {Object} params
 * @param {{transactionNumber: string, isService: boolean, total: number, expectedDate?: Date,
 *   termSnapshot?: {name?: string}}} params.order
 * @param {string} [params.vendorName]
 * @param {string} [params.contactPerson] - the vendor's PIC
 * @param {number} params.precision
 * @param {string} [params.message] - note for the vendor
 */
const buildOrderEmail = ({ order, vendorName, contactPerson, precision, message }) => {
  const label = order.isService ? 'Surat Perintah Kerja (SPK)' : 'Purchase Order (PO)';
  const note = (message || '').trim();
  const lines = [
    `Terlampir ${label} ${order.transactionNumber} sebesar Rp ${formatMoney(order.total, precision)}.`,
    order.expectedDate
      ? `Tanggal ${order.isService ? 'penyelesaian' : 'pengiriman'} yang diharapkan: ${moment
          .tz(order.expectedDate, APP_TIMEZONE)
          .format('DD/MM/YYYY')}.`
      : '',
    order.termSnapshot && order.termSnapshot.name ? `Termin pembayaran: ${order.termSnapshot.name}.` : '',
  ].filter(Boolean);
  const greeting = [vendorName, contactPerson ? `u.p. ${contactPerson}` : ''].filter(Boolean).join(' ');
  return {
    subject: `${order.isService ? 'SPK' : 'Purchase Order'} ${order.transactionNumber}`,
    text: `Yth. ${greeting || 'Bapak/Ibu'},

${lines.join('\n')}
${note ? `\n${note}\n` : ''}
Mohon konfirmasi penerimaan dokumen ini. Terima kasih.`,
  };
};

module.exports = { parseEmails, invalidEmails, resolveOrderRecipients, buildOrderEmail };
