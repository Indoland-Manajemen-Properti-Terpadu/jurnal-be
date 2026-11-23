/**
 * HTML of the purchase order (PO) or work order (SPK) PDF, laid out like the prototype's print (pure, no mongoose,
 * unit tested). The print module loads the data and renders it with Chromium on A4; the page footer (printed date,
 * number and "Halaman x dari y") comes from `buildPurchaseOrderFooter`, so it is right on every page.
 *
 * Layout: company header with the document title and number; a box with the dates, the payment term and the request;
 * the vendor card and the "Kirim ke" card (warehouse) or "Pekerjaan" card (SPK); the lines; the amount in words with
 * the terms of the order beside the totals; the three signatures.
 */
const moment = require('moment-timezone');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney } = require('../../utils/money');
const { terbilang } = require('../../utils/terbilang');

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

/** Initials of the company for the logo square: "Demo Site" -> "DS". */
const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('') || '-';

/**
 * What the payment term means, under its name: "bayar setelah diterima - jatuh tempo saat penerimaan",
 * "3 termin - tempo 30 hari sejak penerimaan", "DP 30% - tempo 14 hari sejak faktur", "dibayar di muka".
 * @param {Object} snapshot - `termSnapshot` of the order
 * @returns {string}
 */
const termDetail = (snapshot) => {
  if (!snapshot) return '';
  if (snapshot.advanceType === 'full') return 'dibayar di muka';
  const basis = snapshot.dueBasis === 'receipt_date' ? 'penerimaan' : 'faktur';
  const parts = [];
  if (snapshot.advanceType === 'partial' && snapshot.advancePercent > 0) parts.push(`DP ${snapshot.advancePercent}%`);
  if (snapshot.billingSplit === 'milestone' && snapshot.installments) parts.push(`${snapshot.installments} termin`);
  if (snapshot.billingSplit === 'recurring' && snapshot.periods) parts.push(`${snapshot.periods} periode`);
  if (snapshot.hasRetention && snapshot.retentionPercent > 0) parts.push(`retensi ${snapshot.retentionPercent}%`);
  if (!parts.length && snapshot.dueBasis === 'receipt_date') parts.push('bayar setelah diterima');
  parts.push(
    snapshot.hasDueTerm !== false && snapshot.dueDays > 0
      ? `tempo ${snapshot.dueDays} hari sejak ${basis}`
      : `jatuh tempo saat ${basis}`
  );
  return parts.join(' - ');
};

/** "CAD · bayar setelah diterima - jatuh tempo saat penerimaan" (the email text uses the one-line form). */
const termText = (snapshot) => {
  if (!snapshot || !snapshot.name) return '-';
  return `${snapshot.name} · ${termDetail(snapshot)}`;
};

/** Unit of a line: its unit, else what an expanded payment term line is counted in. */
const SCHEDULE_UNIT = { TERM: 'termin', PERIOD: 'periode', RETENTION: 'retensi', ADVANCE: 'DP' };
const unitOf = (item) => (item.unit && item.unit.name) || (item.schedule && SCHEDULE_UNIT[item.schedule.kind]) || '-';

const TERMS = {
  goods: [
    'Cantumkan nomor PO pada surat jalan dan faktur.',
    'Barang dikirim ke gudang tujuan di atas, paling lambat tanggal perkiraan tiba.',
    'Barang yang tidak sesuai spesifikasi akan dikembalikan.',
  ],
  service: [
    'Cantumkan nomor SPK pada surat jalan dan faktur.',
    'Pekerjaan diselesaikan paling lambat pada tanggal target selesai di atas.',
    'Pekerjaan yang tidak sesuai lingkup akan diperbaiki tanpa biaya tambahan.',
  ],
};

/** Label and value rows of a card; a row without value is left out. */
const rowsOf = (rows) =>
  rows
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .map(([label, value]) => `<div class="k">${escapeHtml(label)}</div><div class="v">${escapeHtml(value)}</div>`)
    .join('');

/**
 * @param {Object} data
 * @param {Object} data.order - the order (plain object): number, dates, items, totals, termSnapshot, isService, memo
 * @param {{name: string, address?: string, npwp?: string, phone?: string}} [data.company] - the site
 * @param {{name?: string, pic?: string, email?: string, phone?: string, npwp?: string, bank?: string}} [data.vendor]
 * @param {{name: string, code?: string, address?: string, city?: string, pic?: string, phone?: string}} [data.shipTo]
 *   the warehouse the goods go to (PO)
 * @param {string} [data.requestNumber] - the purchase request (FPPBJ) it came from
 * @param {Array<number>} [data.taxRates] - rate of the taxes of the lines, for the tax label
 * @param {{name: string, title?: string}} [data.createdBy]
 * @param {string} [data.approverTitle] - role of the last approver of the procurement ("Building Manager")
 * @param {number} data.precision
 * @returns {string}
 */
const buildPurchaseOrderHtml = ({
  order,
  company = {},
  vendor = {},
  shipTo,
  requestNumber,
  taxRates = [],
  createdBy,
  approverTitle,
  precision,
}) => {
  const money = (value) => `Rp ${formatMoney(value, precision)}`;
  const isService = !!order.isService;
  const docLabel = isService ? 'SPK' : 'PO';
  const items = order.items || [];
  const dpp = (order.subtotal || 0) - (order.discountAmount || 0);
  const rates = [...new Set(taxRates.filter((r) => r > 0))];
  const taxLabel = rates.length === 1 ? `PPN ${rates[0]}%` : 'PPN';
  const companyName = company.name || 'Perusahaan';
  const companyLines = [
    company.address,
    [company.npwp && `NPWP ${company.npwp}`, company.phone && `Telp ${company.phone}`].filter(Boolean).join(' - '),
  ].filter(Boolean);
  const snapshot = order.termSnapshot;

  const metaCells = [
    [`Tanggal ${docLabel}`, longDate(order.transactionDate), ''],
    [isService ? 'Target selesai' : 'Perkiraan tiba', longDate(order.expectedDate), ''],
    ['Termin bayar', (snapshot && snapshot.name) || '-', termDetail(snapshot)],
    ['No. permintaan', requestNumber || '-', ''],
  ];

  const vendorCard = `<div class="card">
      <div class="cap">Vendor</div>
      <div class="title">${escapeHtml(vendor.name || '-')}</div>
      <div class="kv">${rowsOf([
        ['PIC', vendor.pic],
        ['Email', vendor.email],
        ['Telepon', vendor.phone],
        ['NPWP', vendor.npwp],
        ['Rekening', vendor.bank],
      ])}</div>
    </div>`;

  const otherCard = isService
    ? `<div class="card">
      <div class="cap">Pekerjaan</div>
      <div class="title">${items.length} lingkup pekerjaan</div>
      <div class="kv">${rowsOf([
        ['Target selesai', longDate(order.expectedDate)],
        ['Termin', snapshot && snapshot.name],
      ])}</div>
    </div>`
    : `<div class="card">
      <div class="cap">Kirim ke</div>
      <div class="title">${escapeHtml((shipTo && shipTo.name) || order.deliveryAddress || '-')}</div>
      <div class="kv">${rowsOf([
        ['Kode gudang', shipTo && shipTo.code],
        ['Alamat', shipTo ? shipTo.address : order.deliveryAddress],
        ['Kota', shipTo && shipTo.city],
        ['PIC gudang', shipTo && shipTo.pic],
        ['Telepon', shipTo && shipTo.phone],
        ['Tanggal', longDate(order.expectedDate)],
      ])}</div>
    </div>`;

  const lines = items
    .map(
      (item, index) => `<tr>
        <td class="no">${index + 1}</td>
        <td><div class="name">${escapeHtml(item.description || (item.product && item.product.name) || '-')}</div>${
        item.specification ? `<div class="spec">${escapeHtml(item.specification)}</div>` : ''
      }</td>
        <td class="qty">${escapeHtml(qty(item.quantity))}</td>
        <td class="unit">${escapeHtml(unitOf(item))}</td>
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
    ...(order.freightAmount > 0 ? [['Ongkos kirim', money(order.freightAmount)]] : []),
  ];
  const terms = [...TERMS[isService ? 'service' : 'goods'], `Faktur pajak atas nama dan NPWP ${companyName}.`];

  const signature = (caption, name, title) => `<div class="sign">
      <div class="cap">${escapeHtml(caption)}</div>
      <div class="sign-line"></div>
      <div class="sign-name">${escapeHtml(name || '')}&nbsp;</div>
      <div class="sign-title">${escapeHtml(title || '')}&nbsp;</div>
      <div class="sign-date">Tgl: ______________</div>
    </div>`;

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  :root { color-scheme: light; }
  html, body { margin: 0; background: #fff; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #1f2933; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8mm; padding-bottom: 5mm; border-bottom: 2px solid ${PDF_COLOR}; }
  .brand { display: flex; gap: 4mm; align-items: center; min-width: 0; }
  .logo { flex: none; width: 16mm; height: 16mm; border-radius: 3mm; background: ${PDF_COLOR}; color: #fff; font-weight: 700; font-size: 18px; display: flex; align-items: center; justify-content: center; }
  .company { font-size: 17px; font-weight: 700; color: #102a43; }
  .company-line { color: #52606d; margin-top: 2px; font-size: 10.5px; }
  .doc { text-align: right; flex: none; }
  .doc h1 { margin: 0; color: ${PDF_COLOR}; font-size: 23px; white-space: nowrap; letter-spacing: .2px; }
  .doc .number { margin-top: 6px; font-size: 15px; font-weight: 700; color: #102a43; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 6mm; border: 1px solid #d9e2ec; border-radius: 3mm; background: #f8fafc; padding: 3.5mm 0; }
  .meta > div { padding: 0 5mm; border-left: 1px solid #d9e2ec; min-width: 0; }
  .meta > div:first-child { border-left: none; }
  .cap { color: #52606d; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .3px; }
  .meta .val { margin-top: 2.5mm; font-size: 13.5px; font-weight: 700; color: #102a43; overflow-wrap: anywhere; }
  .meta .sub { margin-top: 1.5mm; color: #7b8794; font-size: 9.5px; line-height: 1.45; }
  .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 6mm; }
  .card { background: #eef2f7; border-radius: 3mm; padding: 5mm 5.5mm; min-width: 0; }
  .card .title { margin: 1.5mm 0 3mm; font-size: 16px; font-weight: 700; color: #102a43; overflow-wrap: anywhere; }
  .kv { display: grid; grid-template-columns: 28mm 1fr; row-gap: 1.5mm; column-gap: 3mm; }
  .kv .k { color: #7b8794; }
  .kv .v { color: #1f2933; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
  th { color: #52606d; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .3px; text-align: left; padding: 0 2mm 3mm; border-bottom: 1px solid #cbd2d9; }
  td { padding: 3mm 2mm; border-bottom: 1px solid #e4e7eb; vertical-align: top; }
  th:first-child, td:first-child { padding-left: 0; }
  th:last-child, td:last-child { padding-right: 0; }
  .no { width: 9mm; color: #52606d; }
  .name { font-weight: 700; font-size: 12.5px; color: #102a43; }
  .spec { color: #7b8794; margin-top: 1mm; }
  .qty, th.qty { text-align: right; width: 12mm; white-space: nowrap; }
  .unit { width: 18mm; white-space: nowrap; }
  .num, th.num { text-align: right; white-space: nowrap; }
  .strong { font-weight: 700; color: #102a43; }
  tr { break-inside: avoid; }
  .bottom { display: grid; grid-template-columns: 1fr 44%; gap: 10mm; margin-top: 4mm; break-inside: avoid; }
  .words { margin: 1.5mm 0 4mm; font-style: italic; font-size: 13px; color: #102a43; line-height: 1.4; }
  ol { margin: 2mm 0 0; padding-left: 5mm; color: #1f2933; }
  ol li { margin-bottom: 1mm; padding-left: 1mm; line-height: 1.4; }
  .memo { margin-top: 4mm; color: #52606d; }
  .sum { display: flex; justify-content: space-between; gap: 4mm; padding: 1.5mm 0; color: #52606d; font-size: 12px; }
  .sum span:last-child { color: #1f2933; }
  .grand { display: flex; justify-content: space-between; gap: 4mm; margin-top: 2mm; padding: 4mm 5mm; border-radius: 2.5mm; background: ${PDF_COLOR}; color: #fff; font-size: 16px; font-weight: 700; }
  .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8mm; margin-top: 8mm; break-inside: avoid; }
  .sign-line { height: 15mm; border-bottom: 1px solid #9aa5b1; margin: 0 4mm 3mm 0; }
  .sign-name { font-weight: 700; font-size: 12.5px; color: #102a43; }
  .sign-title { color: #7b8794; margin-top: 1mm; }
  .sign-date { color: #7b8794; margin-top: 1mm; }
</style></head><body>
  <div class="head">
    <div class="brand">
      <div class="logo">${escapeHtml(initialsOf(companyName))}</div>
      <div><div class="company">${escapeHtml(companyName)}</div>${companyLines
    .map((line) => `<div class="company-line">${escapeHtml(line)}</div>`)
    .join('')}</div>
    </div>
    <div class="doc"><h1>${isService ? 'SURAT PERINTAH KERJA' : 'PURCHASE ORDER'}</h1><div class="number">${escapeHtml(
    order.transactionNumber
  )}</div></div>
  </div>
  <div class="meta">${metaCells
    .map(
      ([label, value, sub]) =>
        `<div><div class="cap">${escapeHtml(label)}</div><div class="val">${escapeHtml(value)}</div>${
          sub ? `<div class="sub">${escapeHtml(sub)}</div>` : ''
        }</div>`
    )
    .join('')}</div>
  <div class="cards">${vendorCard}${otherCard}</div>
  <table>
    <thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="qty">Qty</th><th class="unit">Satuan</th><th class="num">Harga satuan</th><th class="num">Jumlah</th></tr></thead>
    <tbody>${lines}</tbody>
  </table>
  <div class="bottom">
    <div>
      <div class="cap">Terbilang</div>
      <div class="words">${escapeHtml(terbilang(Math.round(order.total || 0)))}</div>
      <div class="cap">Ketentuan</div>
      <ol>${terms.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ol>
      ${order.memo ? `<div class="memo"><b>Catatan:</b> ${escapeHtml(order.memo)}</div>` : ''}
    </div>
    <div>
      ${totals
        .map(([label, value]) => `<div class="sum"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`)
        .join('')}
      <div class="grand"><span>Total ${docLabel}</span><span>${escapeHtml(money(order.total))}</span></div>
      ${
        order.advanceAmount > 0
          ? `<div class="sum"><span>Uang muka (DP)</span><span>${escapeHtml(money(order.advanceAmount))}</span></div>`
          : ''
      }
    </div>
  </div>
  <div class="signs">
    ${signature('Dibuat oleh', createdBy && createdBy.name, createdBy && createdBy.title)}
    ${signature('Disetujui oleh', '', approverTitle)}
    ${signature('Diterima vendor', vendor.pic, vendor.name)}
  </div>
</body></html>`;
};

/**
 * Footer of every page (Chromium footer template: inline styles only, it does not see the page CSS).
 * @param {{transactionNumber: string}} order
 * @param {Date} [printedAt]
 * @returns {string}
 */
const buildPurchaseOrderFooter = (
  order,
  printedAt = new Date()
) => `<div style="width:100%;margin:0 16mm;padding-top:3mm;border-top:1px solid #e4e7eb;display:flex;justify-content:space-between;font-family:Arial,Helvetica,sans-serif;font-size:9px;color:#9aa5b1;">
  <span>Dicetak ${escapeHtml(longDate(printedAt))} dari Jurnal Accounting</span>
  <span>${escapeHtml(
    order.transactionNumber
  )} - Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span>
</div>`;

module.exports = { buildPurchaseOrderHtml, buildPurchaseOrderFooter, termText, termDetail, initialsOf };
