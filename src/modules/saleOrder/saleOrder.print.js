const moment = require('moment-timezone');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const STATUS_LABEL = {
  DRAFT: 'Draf',
  WAITING_CONFIRMATION: 'Menunggu Konfirmasi',
  CONFIRMED: 'Dikonfirmasi',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

const day = (value) => (value ? moment.tz(value, APP_TIMEZONE).format('DD/MM/YYYY') : '-');
const nameOf = (contact) => (contact ? contact.companyName || contact.displayName || '' : '');
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const dateLabel = (value) => {
  if (!value) return '-';
  const date = moment.tz(value, APP_TIMEZONE);
  return `${date.format('DD')} ${MONTHS_ID[date.month()]} ${date.format('YYYY')}`;
};

const quantityLabel = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 });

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
      ['Subtotal', money(order.subtotal)],
      ['Diskon', money(order.discountAmount)],
      ...((order.taxBreakdown || []).length
        ? order.taxBreakdown.map((tax) => [tax.name, money(tax.effect === 'deduct' ? -tax.amount : tax.amount)])
        : [['Pajak', money(order.taxAmount)]]),
      ['Total', money(order.finalAmount ?? order.total)],
    ],
    // the internal memo is not for the customer: only the terms and the message printed on the order
    memo: [order.terms && `Syarat: ${order.terms}`, order.message].filter(Boolean).join(' | '),
  };
};

/**
 * Customer-facing A4 order PDF, styled like the sales document reference. User-entered text is escaped before it is
 * placed in HTML; the internal status, memo and quote email message are intentionally not part of the PDF.
 * @param {Object} order - a populated order
 * @param {number} precision - decimal places of amounts (Settings > General)
 * @returns {string} complete HTML document for Chromium
 */
const buildOrderPdfHtml = (order, precision) => {
  const money = (value) => `Rp ${formatMoney(value, precision)}`;
  const email = order.customer?.emails?.find(Boolean) || '';
  const rows = (order.items || [])
    .map((item, index) => {
      const productName = item.product && item.product.name;
      const description = productName || item.description || '-';
      const lineDescription =
        productName && item.description && item.description !== productName
          ? `<div class="item-description">${escapeHtml(item.description)}</div>`
          : '';
      const lineTotal =
        (item.amount || 0) - (item.discountAmount || 0) + (item.taxAmount || 0) - (item.withholdingAmount || 0);
      return `<tr>
        <td class="index">${index + 1}</td>
        <td>${escapeHtml(description)}${lineDescription}</td>
        <td class="number">${escapeHtml(quantityLabel(item.quantity))}</td>
        <td class="number nowrap">${escapeHtml(money(item.unitPrice))}</td>
        <td class="number nowrap strong">${escapeHtml(money(lineTotal))}</td>
      </tr>`;
    })
    .join('');
  const paymentTerm = order.paymentTerm?.name || '-';
  const taxTotals = (order.taxBreakdown || []).length
    ? order.taxBreakdown.map((tax) => [tax.name, tax.effect === 'deduct' ? -tax.amount : tax.amount])
    : [];
  if (taxTotals.length === 0 && order.taxAmount > 0) taxTotals.push(['Pajak', order.taxAmount]);
  const optionalTotals = [order.discountAmount > 0 ? ['Diskon', order.discountAmount] : null, ...taxTotals]
    .filter(Boolean)
    .map(
      ([label, amount]) =>
        `<tr><td>${escapeHtml(label)}</td><td class="number nowrap">${escapeHtml(money(amount))}</td></tr>`
    )
    .join('');
  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8">
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        color: #222;
        font-family: "Times New Roman", Times, serif;
        font-size: 11px;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 24px;
        padding: 12mm 17mm 11mm;
        background: #103b82;
        color: #fff;
      }
      .title { margin: 0 0 6px; font-size: 18px; line-height: 1.2; }
      .brand, .amount { color: #d7e4fa; font-size: 10px; }
      .brand { margin-top: 1mm; }
      .number-block { flex-shrink: 0; padding-top: 0.5mm; text-align: right; }
      .order-number { margin-bottom: 14px; font-size: 15px; font-weight: 700; }
      main { padding: 7mm 17mm 18mm; }
      .details {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        padding-bottom: 12mm;
        border-bottom: 1px solid #d7dce3;
      }
      .customer-label { margin-bottom: 6px; color: #103b82; font-weight: 700; }
      .customer-name { margin-bottom: 5px; font-size: 12px; font-weight: 700; }
      .customer-email { color: #737b86; }
      .meta { display: grid; grid-template-columns: 1fr auto; gap: 7px 12px; align-content: start; }
      .meta-label { color: #737b86; }
      .meta-value { text-align: right; font-weight: 700; }
      .items { width: 100%; margin-top: 3mm; border-collapse: collapse; }
      .items th {
        padding: 8px 3px;
        background: #eef4ff;
        color: #103b82;
        text-align: left;
        font-size: 9px;
      }
      .items th.number, .items td.number { text-align: right; }
      .items td { padding: 9px 3px; border-bottom: 1px solid #d7dce3; vertical-align: top; }
      .items .index { width: 30px; text-align: left; }
      .item-description { margin-top: 4px; color: #737b86; }
      .items .nowrap, .totals .nowrap { white-space: nowrap; }
      .items .strong { font-weight: 700; }
      .totals { width: 52%; margin: 24px 0 0 auto; border-collapse: collapse; table-layout: fixed; }
      .totals td { padding: 5px 8px; color: #737b86; }
      .totals td:first-child { width: 53%; text-align: right; }
      .totals td.number { color: #222; text-align: right; }
      .grand-total {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        width: 55%;
        margin: 7px -2mm 0 auto;
        padding: 10px 7px 10px 12px;
        background: #eef4ff;
        color: #103b82;
        font-size: 12px;
        font-weight: 700;
      }
      tr { page-break-inside: avoid; }
    </style>
  </head>
  <body>
    <header class="header">
      <div>
        <h1 class="title">PESANAN PENJUALAN</h1>
        <div class="brand">Jurnal Accounting</div>
      </div>
      <div class="number-block">
        <div class="order-number">${escapeHtml(order.transactionNumber)}</div>
        <div class="amount">Nilai pesanan ${escapeHtml(money(order.finalAmount ?? order.total))}</div>
      </div>
    </header>
    <main>
      <section class="details">
        <div>
          <div class="customer-label">Ditagihkan kepada</div>
          <div class="customer-name">${escapeHtml(nameOf(order.customer))}</div>
          ${email ? `<div class="customer-email">${escapeHtml(email)}</div>` : ''}
        </div>
        <div class="meta">
          <span class="meta-label">Tanggal pesanan</span><span class="meta-value">${escapeHtml(
            dateLabel(order.transactionDate)
          )}</span>
          <span class="meta-label">Target selesai</span><span class="meta-value">${escapeHtml(
            dateLabel(order.targetDate)
          )}</span>
          <span class="meta-label">Termin pembayaran</span><span class="meta-value">${escapeHtml(paymentTerm)}</span>
        </div>
      </section>
      <table class="items">
        <thead><tr>
          <th class="index">No</th><th>Barang atau jasa</th><th class="number">Jumlah</th>
          <th class="number">Harga satuan</th><th class="number">Jumlah harga</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <table class="totals"><tbody>
        <tr><td>Subtotal</td><td class="number nowrap">${escapeHtml(money(order.subtotal))}</td></tr>
        ${optionalTotals}
      </tbody></table>
      <div class="grand-total"><span>Total pesanan</span><span>${escapeHtml(
        money(order.finalAmount ?? order.total)
      )}</span></div>
    </main>
  </body>
</html>`;
};

const orderPdfFooter = (orderNumber, printedAt = new Date()) => {
  const printDate = escapeHtml(dateLabel(printedAt));
  return `<div style="width:100%;padding:0 17mm;color:#737b86;font-family:'Times New Roman',Times,serif;font-size:8px;transform:translateY(-11mm);">
    <table style="width:100%;border-top:1px solid #c7d8f7;border-collapse:collapse;"><tr>
      <td style="padding-top:7px;">Dicetak ${printDate} dari Dashboard Jurnal</td>
      <td style="padding-top:7px;text-align:right;">${escapeHtml(orderNumber)}</td>
    </tr></table>
  </div>`;
};

module.exports = { buildOrderDocument, buildOrderPdfHtml, orderPdfFooter, STATUS_LABEL };
