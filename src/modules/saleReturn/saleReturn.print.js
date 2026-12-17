const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');
const { SETTLEMENT } = require('./saleReturn.constant');

const APP_TIMEZONE = 'Asia/Jakarta';

const STATUS_LABEL = {
  DRAFT: 'Draf',
  PENDING_APPROVAL: 'Menunggu persetujuan',
  REJECTED: 'Ditolak',
  ISSUED: 'Terbit',
  COMPLETED: 'Selesai',
  VOID: 'Dibatalkan',
};
const SETTLEMENT_LABEL = {
  [SETTLEMENT.REDUCE_INVOICE]: 'Potong tagihan faktur',
  [SETTLEMENT.CUSTOMER_CREDIT]: 'Kredit pelanggan',
};

const day = (value) => (value ? moment.tz(value, APP_TIMEZONE).format('DD/MM/YYYY') : '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');

/**
 * Content of the return PDF, in the shape `renderDocument` (purchase.print.js) takes. Pure: no database, so the
 * amounts and labels can be tested.
 * @param {Object} ret - a populated return
 * @param {string} status - display status of the return (`DRAFT`, `ISSUED`, `COMPLETED`, `VOID`)
 * @param {number} precision - decimal places of amounts (Settings > General)
 */
const buildReturnDocument = (ret, status, precision) => {
  const money = (value) => formatMoney(value, precision);
  return {
    title: 'Retur Penjualan',
    number: ret.transactionNumber,
    party: ['Pelanggan', nameOf(ret.customer)],
    meta: [
      ['Tanggal', day(ret.transactionDate)],
      ['Faktur', ret.saleNumber || '-'],
      ['Alasan', ret.reason],
      ['Penyelesaian', SETTLEMENT_LABEL[ret.settlement] || '-'],
      ['Status', STATUS_LABEL[status]],
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Item' },
      { label: 'Qty', align: 'right' },
      { label: 'Jumlah', align: 'right' },
      { label: 'Pajak', align: 'right' },
    ],
    rows: ret.items.map((item, index) => [
      String(index + 1),
      (item.product && item.product.name) || item.description || '-',
      String(item.quantity),
      money(item.amount - item.discountAmount),
      (item.taxBreakdown || []).length
        ? item.taxBreakdown
            .map((detail) => `${detail.name} ${detail.effect === 'deduct' ? '-' : '+'}${money(detail.amount)}`)
            .join(', ')
        : money(item.taxAmount),
    ]),
    totals: [
      ['Subtotal', money(ret.net)],
      ...((ret.taxBreakdown || []).length
        ? ret.taxBreakdown.map((detail) => [detail.name, money(detail.effect === 'deduct' ? -detail.amount : detail.amount)])
        : [
            ['Pajak', money(ret.taxAmount)],
            ...(ret.withholdingAmount > 0 ? [['PPh dipotong', money(-ret.withholdingAmount)]] : []),
          ]),
      ['Total retur', money(ret.finalAmount)],
      ['Potong tagihan faktur', money(ret.appliedToInvoice)],
      ['Kredit pelanggan', money(ret.finalAmount - ret.appliedToInvoice)],
    ],
    memo: ret.memo || '',
  };
};

module.exports = { buildReturnDocument, STATUS_LABEL };
