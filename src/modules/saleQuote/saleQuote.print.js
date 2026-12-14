const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');
const { getDisplayStatus } = require('./saleQuote.logic');

const APP_TIMEZONE = 'Asia/Jakarta';

const STATUS_LABEL = {
  DRAFT: 'Draf',
  SENT: 'Menunggu Jawaban',
  ACCEPTED: 'Diterima',
  REJECTED: 'Ditolak',
  EXPIRED: 'Kedaluwarsa',
  VOID: 'Dibatalkan',
};

const day = (value) => (value ? moment.tz(value, APP_TIMEZONE).format('DD/MM/YYYY') : '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');

/**
 * Content of the quote PDF, in the shape `renderDocument` (purchase.print.js) takes. Pure: no database, so the
 * amounts and labels can be tested.
 * @param {Object} quote - a populated quote
 * @param {number} precision - decimal places of amounts (Settings > General)
 */
const buildQuoteDocument = (quote, precision) => {
  const money = (value) => formatMoney(value, precision);
  return {
    title: 'Penawaran Penjualan',
    number: quote.transactionNumber,
    party: ['Pelanggan', nameOf(quote.customer)],
    meta: [
      ['Tanggal', day(quote.transactionDate)],
      ['Berlaku sampai', day(quote.validUntil)],
      ['Status', STATUS_LABEL[getDisplayStatus(quote)]],
      ...(quote.unitTower ? [['Unit / Tower', quote.unitTower]] : []),
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Item' },
      { label: 'Qty', align: 'right' },
      { label: 'Harga', align: 'right' },
      { label: 'Pajak', align: 'right' },
      { label: 'Jumlah', align: 'right' },
    ],
    rows: quote.items.map((item, index) => [
      String(index + 1),
      `${(item.product && item.product.name) || item.description || '-'}${
        (item.taxBreakdown || []).length ? ` · ${item.taxBreakdown.map((tax) => tax.name).join(', ')}` : ''
      }`,
      String(item.quantity),
      money(item.unitPrice),
      (item.taxBreakdown || []).length
        ? item.taxBreakdown.map((tax) => `${tax.effect === 'deduct' ? '-' : '+'}${money(tax.amount)}`).join(', ')
        : money(item.taxAmount),
      money(item.amount),
    ]),
    totals: [
      ['Subtotal', money(quote.subtotal)],
      ['Diskon', money(quote.discountAmount)],
      ...((quote.taxBreakdown || []).length
        ? quote.taxBreakdown.map((tax) => [tax.name, money(tax.effect === 'deduct' ? -tax.amount : tax.amount)])
        : [['Pajak', money(quote.taxAmount)]]),
      ['Total', money(quote.finalAmount ?? quote.total)],
    ],
    // the internal memo is not for the customer: only the terms and the message printed on the quote
    memo: [quote.terms && `Syarat: ${quote.terms}`, quote.message].filter(Boolean).join(' | '),
  };
};

module.exports = { buildQuoteDocument };
