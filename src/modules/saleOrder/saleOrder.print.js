const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';

const STATUS_LABEL = {
  DRAFT: 'Draf',
  WAITING_CONFIRMATION: 'Menunggu Konfirmasi',
  CONFIRMED: 'Dikonfirmasi',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

const day = (value) => (value ? moment.tz(value, APP_TIMEZONE).format('DD/MM/YYYY') : '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');

/**
 * Content of the order PDF, in the shape `renderDocument` (purchase.print.js) takes. Pure: no database, so the
 * amounts and labels can be tested.
 * @param {Object} order - a populated order
 * @param {number} precision - decimal places of amounts (Settings > General)
 */
const buildOrderDocument = (order, precision) => {
  const money = (value) => formatMoney(value, precision);
  return {
    title: 'Pesanan Penjualan',
    number: order.transactionNumber,
    party: ['Pelanggan', nameOf(order.customer)],
    meta: [
      ['Tanggal', day(order.transactionDate)],
      ['Target selesai', day(order.targetDate)],
      ['Status', STATUS_LABEL[order.status]],
      ...(order.unitTower ? [['Unit / Tower', order.unitTower]] : []),
      ...(order.deliveryAddress ? [['Alamat pengiriman', order.deliveryAddress]] : []),
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Item' },
      { label: 'Qty', align: 'right' },
      { label: 'Harga', align: 'right' },
      { label: 'Pajak', align: 'right' },
      { label: 'Jumlah', align: 'right' },
    ],
    rows: order.items.map((item, index) => [
      String(index + 1),
      (item.product && item.product.name) || item.description || '-',
      String(item.quantity),
      money(item.unitPrice),
      money(item.taxAmount),
      money(item.amount),
    ]),
    totals: [
      ['Subtotal', money(order.subtotal)],
      ['Diskon', money(order.discountAmount)],
      ['Pajak', money(order.taxAmount)],
      ['Total', money(order.total)],
    ],
    // the internal memo is not for the customer: only the terms and the message printed on the order
    memo: [order.terms && `Syarat: ${order.terms}`, order.message].filter(Boolean).join(' | '),
  };
};

module.exports = { buildOrderDocument, STATUS_LABEL };
