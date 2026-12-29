const { normalizePrecision, roundMoney, formatMoney } = require('../../utils/money');
const { dateLabel, dateOf } = require('../purchase/purchase.list.calc');

const nameOf = (value) => value?.displayName || value?.companyName || value?.name || '';

/** A detail report shared by PDF, Excel and CSV. Totals come from the stored return, not rounded rows. */
const buildReturnDetail = (doc, { precision, exportedAt = new Date() } = {}) => {
  const digits = normalizePrecision(precision);
  const rows = (doc.items || []).map((item) => [
    item.description || nameOf(item.product),
    Number(item.quantity || 0),
    nameOf(item.unit),
    roundMoney(item.amount, digits),
    roundMoney(item.discountAmount, digits),
    roundMoney(item.taxAmount, digits),
  ]);
  const columns = [
    { label: 'BARANG / JASA', width: 38, type: 'text' },
    { label: 'JUMLAH', width: 12, type: 'text' },
    { label: 'SATUAN', width: 15, type: 'text' },
    { label: 'NILAI', width: 20, type: 'money' },
    { label: 'DISKON', width: 20, type: 'money' },
    { label: 'PAJAK', width: 20, type: 'money' },
  ];
  const line = (label, value) => [label, '', '', roundMoney(value, digits), '', ''];
  return {
    kind: 'returnDetail',
    title: `RETUR PEMBELIAN ${doc.transactionNumber}`,
    sheet: 'Detail Retur Pembelian',
    filename: `Retur-Pembelian-${doc.transactionNumber.replace(/[^a-zA-Z0-9-]/g, '-')}`,
    exportedAt: dateOf(exportedAt),
    period: dateLabel(doc.transactionDate),
    count: 1,
    precision: digits,
    columns,
    rows,
    foot: [
      line('Nilai barang', doc.amount),
      line('Diskon', -doc.discountAmount),
      line('Pajak', doc.taxAmount),
      ...(doc.withholdingAmount ? [line('Potongan PPh', -doc.withholdingAmount)] : []),
      line('TOTAL RETUR', doc.finalAmount),
    ],
    meta: [
      ['NOMOR RETUR', doc.transactionNumber],
      ['TANGGAL', dateLabel(doc.transactionDate)],
      ['VENDOR', nameOf(doc.vendor)],
      ['FAKTUR', doc.billRef?.transactionNumber || ''],
      ['STATUS', doc.statusLabel || doc.status],
      ['PENYELESAIAN', doc.settlementLabel || doc.settlement],
      ['ALASAN', doc.reason || ''],
      ['TOTAL RETUR', `Rp ${formatMoney(doc.finalAmount, digits)}`],
    ],
  };
};

module.exports = { buildReturnDetail };
