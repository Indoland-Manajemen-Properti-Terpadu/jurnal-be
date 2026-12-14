const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';

/**
 * Subject and text of the email that carries the order PDF.
 * @param {{order: {transactionNumber: string, targetDate?: Date|null, total: number}, customerName?: string,
 *   precision: number, message?: string}} params
 */
const buildOrderEmail = ({ order, customerName, precision, message }) => {
  const note = (message || '').trim();
  const target = order.targetDate
    ? `, target selesai ${moment.tz(order.targetDate, APP_TIMEZONE).format('DD/MM/YYYY')}`
    : '';
  return {
    subject: `Pesanan ${order.transactionNumber}`,
    text: `Yth. ${customerName || 'Pelanggan'},

Terlampir pesanan ${order.transactionNumber} sebesar Rp ${formatMoney(order.finalAmount ?? order.total, precision)}${target}.
${note ? `\n${note}\n` : ''}
Terima kasih.`,
  };
};

module.exports = { buildOrderEmail };
