const httpStatus = require('http-status');
const moment = require('moment-timezone');
const pdf = require('html-pdf');
const ApiError = require('../../utils/ApiError');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const money = (value) => Number(value || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (value) => (value ? moment(value).format('DD/MM/YYYY') : '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');

/**
 * HTML of a purchase document. Everything that comes from data is escaped.
 * @param {Object} doc - `{ title, number, meta: [[label, value]], party: [label, name], columns: [{label, align}],
 *   rows: Array<Array<string>>, totals: [[label, value]], memo }`
 */
const renderDocument = ({ title, number, meta, party, columns, rows, totals, memo }) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 11px; color: #222; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #bbb; padding: 5px 6px; }
  th { background: #f0f0f0; }
  .right { text-align: right; } .center { text-align: center; }
  .meta td { border: none; padding: 2px 6px 2px 0; }
  .totals { width: 45%; margin-left: 55%; }
</style></head><body>
  <h1>${escapeHtml(title)}</h1>
  <div>${escapeHtml(number)}</div>
  <table class="meta"><tbody>
    <tr><td><b>${escapeHtml(party[0])}</b></td><td>${escapeHtml(party[1])}</td></tr>
    ${meta.map(([label, value]) => `<tr><td><b>${escapeHtml(label)}</b></td><td>${escapeHtml(value)}</td></tr>`).join('')}
  </tbody></table>
  <table><thead><tr>${columns
    .map((c) => `<th class="${c.align || ''}">${escapeHtml(c.label)}</th>`)
    .join('')}</tr></thead><tbody>
    ${rows
      .map(
        (row) =>
          `<tr>${row.map((cell, i) => `<td class="${columns[i].align || ''}">${escapeHtml(cell)}</td>`).join('')}</tr>`
      )
      .join('')}
  </tbody></table>
  <table class="totals"><tbody>
    ${totals
      .map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td class="right">${escapeHtml(value)}</td></tr>`)
      .join('')}
  </tbody></table>
  ${memo ? `<p><b>Catatan:</b> ${escapeHtml(memo)}</p>` : ''}
</body></html>`;

const toPdfBuffer = (html) =>
  new Promise((resolve, reject) => {
    pdf
      .create(html, { format: 'A4', border: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' } })
      .toBuffer((err, buffer) => {
        if (err) reject(new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Gagal membuat PDF'));
        else resolve(buffer);
      });
  });

/**
 * PDF of a purchase order.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchaseOrder = async (orderId, site) => {
  const po = await PurchaseOrder.findOne({ _id: orderId, site });
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');

  const rows = po.items.map((item, index) => [
    String(index + 1),
    (item.product && item.product.name) || item.description || '-',
    String(item.quantity),
    (item.unit && item.unit.name) || '',
    money(item.unitPrice),
    money(item.taxAmount),
    money(item.amount),
  ]);
  const html = renderDocument({
    title: 'Purchase Order',
    number: po.transactionNumber,
    party: ['Vendor', nameOf(po.vendor)],
    meta: [
      ['Tanggal', day(po.transactionDate)],
      ['Tanggal dibutuhkan', day(po.expectedDate)],
      ['Alamat pengiriman', po.deliveryAddress || '-'],
      ['Status', po.status],
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Item' },
      { label: 'Qty', align: 'right' },
      { label: 'Satuan' },
      { label: 'Harga', align: 'right' },
      { label: 'Pajak', align: 'right' },
      { label: 'Jumlah', align: 'right' },
    ],
    rows,
    totals: [
      ['Subtotal', money(po.subtotal)],
      ['Diskon', money(po.discountAmount)],
      ['Pajak', money(po.taxAmount)],
      ['Total', money(po.total)],
      ['Potongan PPh', money(po.withholdingAmount)],
      ['Total dibayar ke vendor', money(po.finalAmount)],
    ],
    memo: po.memo,
  });
  return { buffer: await toPdfBuffer(html), filename: `po-${po.transactionNumber}.pdf` };
};

/**
 * PDF of a payment voucher.
 * @returns {Promise<{buffer: Buffer, filename: string}>}
 */
const printPurchasePayment = async (paymentId, site) => {
  const payment = await PurchasePayment.findOne({ _id: paymentId, site });
  if (!payment) throw new ApiError(httpStatus.NOT_FOUND, 'Payment voucher tidak ditemukan');
  const bills = await PurchaseBill.find({ _id: { $in: payment.items.map((i) => i.bill) }, site });
  const billOf = new Map(bills.map((b) => [String(b._id), b]));

  const rows = payment.items.map((item, index) => {
    const bill = billOf.get(String(item.bill));
    return [
      String(index + 1),
      bill ? bill.transactionNumber : '-',
      bill ? bill.vendorInvoiceNumber || '-' : '-',
      bill ? day(bill.dueDate) : '-',
      money(item.amount),
    ];
  });
  const html = renderDocument({
    title: 'Payment Voucher',
    number: payment.transactionNumber,
    party: ['Dibayarkan kepada', nameOf(payment.vendor)],
    meta: [
      ['Tanggal', day(payment.transactionDate)],
      ['Metode pembayaran', (payment.paymentMethod && payment.paymentMethod.name) || '-'],
      ['No. referensi', payment.referenceNumber || '-'],
      ['Status', payment.status],
    ],
    columns: [
      { label: 'No', align: 'center' },
      { label: 'Tagihan' },
      { label: 'No. faktur vendor' },
      { label: 'Jatuh tempo' },
      { label: 'Dibayar', align: 'right' },
    ],
    rows,
    totals: [
      ['Total dibayar', money(payment.totalAmount)],
      ['Biaya admin', money(payment.adminFee)],
    ],
    memo: payment.memo,
  });
  return { buffer: await toPdfBuffer(html), filename: `payment-voucher-${payment.transactionNumber}.pdf` };
};

module.exports = { escapeHtml, renderDocument, printPurchaseOrder, printPurchasePayment };
