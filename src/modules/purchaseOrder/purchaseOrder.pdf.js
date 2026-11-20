/**
 * HTML of the purchase order (PO) or work order (SPK) PDF. Pure (no mongoose, unit tested): the print module loads
 * the data and renders this with Chromium (A4, no page margin: the header band runs to the edges).
 *
 * Layout: a brand colored header (title, number, status), the vendor on the left and the order details on the right
 * (label and value in two columns, so a long value wraps instead of running over its label), the lines, the totals,
 * the signatures and a footer.
 */
const moment = require('moment-timezone');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const longDate = (value) => (value ? moment.tz(value, APP_TIMEZONE).locale('id').format('D MMM YYYY') : '-');
const qty = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 });

/** "CAD — bayar setelah diterima · jatuh tempo 30 hari sejak penerimaan". */
const termText = (snapshot) => {
  if (!snapshot || !snapshot.name) return '-';
  const basis = snapshot.dueBasis === 'receipt_date' ? 'penerimaan' : 'faktur';
  if (snapshot.advanceType === 'full') return `${snapshot.name} · dibayar di muka`;
  const due =
    snapshot.hasDueTerm !== false && snapshot.dueDays > 0
      ? `jatuh tempo ${snapshot.dueDays} hari sejak ${basis}`
      : `jatuh tempo saat ${basis}`;
  return `${snapshot.name} · ${due}`;
};

/**
 * @param {Object} data
 * @param {Object} data.order - the order (plain object): number, dates, items, totals, termSnapshot, isService, memo
 * @param {string} data.statusLabel
 * @param {Object} data.vendor - `{ name, npwp, pic, phone, address, bank }`
 * @param {string} [data.warehouse] - warehouse name or delivery address
 * @param {string} [data.requestNumber] - the purchase request (FPPBJ) it came from
 * @param {Array<{rate: number}>} [data.taxRates] - rate of the taxes of the lines, for the tax label
 * @param {{name: string, title?: string}} [data.createdBy]
 * @param {string} [data.siteName]
 * @param {number} data.precision
 * @param {Date} [data.printedAt]
 * @returns {string}
 */
const buildPurchaseOrderHtml = ({
  order,
  statusLabel,
  vendor = {},
  warehouse,
  requestNumber,
  taxRates = [],
  createdBy,
  siteName,
  precision,
  printedAt = new Date(),
}) => {
  const money = (value) => `Rp ${formatMoney(value, precision)}`;
  const isService = !!order.isService;
  const title = isService ? 'SURAT PERINTAH KERJA' : 'PURCHASE ORDER';
  const docLabel = isService ? 'SPK' : 'PO';
  const dpp = (order.subtotal || 0) - (order.discountAmount || 0);
  const rates = [...new Set(taxRates.filter((r) => r > 0))];
  const taxLabel = rates.length === 1 ? `PPN ${rates[0]}%` : 'Pajak';

  const vendorLines = [
    vendor.npwp && `NPWP ${vendor.npwp}`,
    vendor.pic && `PIC ${vendor.pic}`,
    vendor.phone,
    vendor.address,
    vendor.bank,
  ].filter(Boolean);

  const meta = [
    [`Tanggal ${docLabel}`, longDate(order.transactionDate)],
    [isService ? 'Target selesai' : 'Perkiraan tiba', longDate(order.expectedDate)],
    [isService ? 'Lokasi pekerjaan' : 'Gudang tujuan', warehouse || '-'],
    ['Termin bayar', termText(order.termSnapshot)],
    ['Dari permintaan', requestNumber || '-'],
    ...(order.warranty ? [['Garansi', order.warranty]] : []),
  ];

  const rows = (order.items || [])
    .map(
      (item, index) => `<tr>
        <td class="no">${index + 1}</td>
        <td class="desc">${escapeHtml(item.description || (item.product && item.product.name) || '-')}${
        item.specification ? `<div class="spec">${escapeHtml(item.specification)}</div>` : ''
      }</td>
        <td class="num">${escapeHtml(qty(item.quantity))}${
        item.unit && item.unit.name ? ` ${escapeHtml(item.unit.name)}` : ''
      }</td>
        <td class="num">${escapeHtml(money(item.unitPrice))}</td>
        <td class="num strong">${escapeHtml(money(item.quantity * item.unitPrice))}</td>
      </tr>`
    )
    .join('');

  const totals = [
    ...(order.discountAmount > 0
      ? [
          ['Subtotal', money(order.subtotal)],
          ['Diskon', `- ${money(order.discountAmount)}`],
        ]
      : []),
    ['DPP', money(dpp)],
    ...(order.taxAmount > 0 ? [[taxLabel, money(order.taxAmount)]] : []),
  ];

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  :root { color-scheme: light; }
  body { margin: 0; background: #fff; font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #1f2933; }
  .page { min-height: 297mm; display: flex; flex-direction: column; }
  .header { background: ${PDF_COLOR}; color: #fff; padding: 12mm 14mm 9mm; display: flex; justify-content: space-between; gap: 10mm; }
  .header h1 { margin: 0; font-size: 20px; letter-spacing: .3px; }
  .header .number { font-size: 18px; font-weight: 700; text-align: right; white-space: nowrap; }
  .header .sub { margin-top: 5px; font-size: 10px; opacity: .85; }
  .header .right { text-align: right; }
  .content { padding: 9mm 14mm 0; flex: 1; display: flex; flex-direction: column; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; padding-bottom: 7mm; border-bottom: 1px solid #d5dbe3; }
  .caption { color: ${PDF_COLOR}; font-weight: 700; font-size: 9.5px; margin-bottom: 4px; }
  .vendor-name { font-size: 13px; font-weight: 700; margin-bottom: 4px; }
  .muted { color: #52606d; line-height: 1.55; }
  .meta { display: grid; grid-template-columns: max-content 1fr; column-gap: 6mm; row-gap: 3px; align-items: start; }
  .meta .label { color: #52606d; white-space: nowrap; }
  .meta .value { font-weight: 700; text-align: right; overflow-wrap: anywhere; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 6mm; }
  table.lines th { background: #eaf1fb; color: ${PDF_COLOR}; font-size: 9.5px; font-weight: 700; text-align: left; padding: 6px 8px; }
  table.lines td { padding: 8px; border-bottom: 1px solid #e4e7eb; vertical-align: top; }
  table.lines th.num, table.lines td.num { text-align: right; white-space: nowrap; }
  table.lines .no { width: 26px; }
  table.lines .strong { font-weight: 700; }
  .spec { color: #7b8794; font-size: 9.5px; margin-top: 2px; }
  .totals { margin: 5mm 0 0 auto; width: 46%; }
  .totals .row { display: flex; justify-content: space-between; gap: 6mm; padding: 2px 8px; color: #52606d; }
  .totals .row span:last-child { color: #1f2933; }
  .totals .grand { display: flex; justify-content: space-between; gap: 6mm; margin-top: 4px; padding: 8px; background: #eaf1fb; color: ${PDF_COLOR}; font-weight: 700; font-size: 12px; }
  .memo { margin-top: 6mm; color: #52606d; }
  .spacer { flex: 1; min-height: 12mm; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; break-inside: avoid; }
  .signatures .line { margin-top: 16mm; width: 62mm; border-top: 1px solid #9aa5b1; padding-top: 4px; }
  .footer { display: flex; justify-content: space-between; gap: 6mm; margin: 8mm 0 9mm; padding-top: 4mm; border-top: 1px solid #e4e7eb; color: #7b8794; font-size: 9px; }
  tr { break-inside: avoid; }
</style></head><body><div class="page">
  <div class="header">
    <div><h1>${title}</h1><div class="sub">${escapeHtml(siteName || 'Jurnal Accounting')}</div></div>
    <div class="right"><div class="number">${escapeHtml(order.transactionNumber)}</div><div class="sub">${escapeHtml(
    statusLabel || ''
  )}</div></div>
  </div>
  <div class="content">
    <div class="parties">
      <div>
        <div class="caption">Kepada vendor</div>
        <div class="vendor-name">${escapeHtml(vendor.name || '-')}</div>
        <div class="muted">${vendorLines.map(escapeHtml).join('<br>')}</div>
      </div>
      <div class="meta">${meta
        .map(
          ([label, value]) => `<div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value)}</div>`
        )
        .join('')}</div>
    </div>
    <table class="lines">
      <thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="num">Jumlah</th><th class="num">Harga satuan</th><th class="num">Jumlah harga</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="totals">
      ${totals
        .map(([label, value]) => `<div class="row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`)
        .join('')}
      <div class="grand"><span>Total ${docLabel}</span><span>${escapeHtml(money(order.total))}</span></div>
      ${
        order.advanceAmount > 0
          ? `<div class="row"><span>Uang muka (DP)</span><span>${escapeHtml(money(order.advanceAmount))}</span></div>`
          : ''
      }
    </div>
    ${order.memo ? `<div class="memo"><b>Catatan:</b> ${escapeHtml(order.memo)}</div>` : ''}
    <div class="spacer"></div>
    <div class="signatures">
      <div><div class="caption">Dibuat oleh</div><div class="line">${escapeHtml(
        (createdBy && (createdBy.title || createdBy.name)) || ''
      )}</div></div>
      <div><div class="caption">Disetujui vendor</div><div class="line">${escapeHtml(
        vendor.pic || vendor.name || ''
      )}</div></div>
    </div>
    <div class="footer">
      <span>Dicetak ${escapeHtml(longDate(printedAt))}${siteName ? ` dari ${escapeHtml(siteName)}` : ''}</span>
      <span>${escapeHtml(order.transactionNumber)}</span>
    </div>
  </div>
</div></body></html>`;
};

module.exports = { buildPurchaseOrderHtml, termText };
