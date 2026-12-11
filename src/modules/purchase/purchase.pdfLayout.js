/**
 * Shared layout of the purchase document PDFs (PO/SPK, FPPBJ, FPB/BAPP, bill), as the prototype prints them. Pure
 * (no mongoose, unit tested through the documents): each document builds its parts with these helpers and the print
 * module renders the page with Chromium on A4, with `pageFooter` as the footer of every page.
 *
 * Parts, top to bottom: `head` (company, title, number), `metaBox` (four key facts), two `card`s,
 * the document's own table, its bottom block, `signatures`.
 */
const moment = require('moment-timezone');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';

/** Margins of the page; the footer sits in the bottom margin. */
const PAGE_MARGIN = { top: '12mm', right: '16mm', bottom: '18mm', left: '16mm' };

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const longDate = (value) => (value ? moment.tz(value, APP_TIMEZONE).locale('id').format('D MMM YYYY') : '-');
const qty = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 });
const moneyOf = (precision) => (value) => `Rp ${formatMoney(value, precision)}`;
const blank = (value) => value === undefined || value === null || String(value).trim() === '';

/** Initials of the company for the logo square: "Demo Site" -> "DS". */
const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('') || '-';

/** Company address line and "NPWP ... - Telp ..." line; empty lines are left out. */
const companyLinesOf = (company = {}) =>
  [
    company.address,
    [company.npwp && `NPWP ${company.npwp}`, company.phone && `Telp ${company.phone}`].filter(Boolean).join(' - '),
  ].filter(Boolean);

const STYLES = `
  * { box-sizing: border-box; }
  :root { color-scheme: light; }
  html, body { margin: 0; background: #fff; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #1f2933; }
  .head { display: flex; flex-direction: column; align-items: flex-start; gap: 4mm; padding-bottom: 5mm; border-bottom: 2px solid ${PDF_COLOR}; }
  .brand { display: flex; width: 100%; justify-content: space-between; gap: 4mm; align-items: flex-start; }
  .logo { flex: none; width: 16mm; height: 16mm; border-radius: 3mm; background: ${PDF_COLOR}; color: #fff; font-weight: 700; font-size: 18px; display: flex; align-items: center; justify-content: center; }
  .logo-img { flex: none; max-width: 45mm; max-height: 16mm; object-fit: contain; }
  .brand-info { max-width: 115mm; min-width: 0; margin-left: auto; }
  .company { text-align: right; font-size: 17px; font-weight: 700; color: #102a43; }
  .company-line { text-align: right; color: #52606d; margin-top: 2px; font-size: 10.5px; line-height: 1.35; overflow-wrap: anywhere; }
  .doc { text-align: left; min-width: 0; }
  .doc h1 { margin: 0; color: ${PDF_COLOR}; font-size: 23px; line-height: 1.15; letter-spacing: .2px; }
  .doc h1.long { font-size: 20px; white-space: nowrap; }
  .doc .number { margin-top: 6px; font-size: 15px; font-weight: 700; color: #102a43; }
  .doc-watermark { position: fixed; top: 44%; left: 50%; transform: translate(-50%, -50%) rotate(-24deg); color: #b42318; opacity: .12; font-size: 68px; font-weight: 800; letter-spacing: 5px; white-space: nowrap; pointer-events: none; z-index: 20; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 6mm; border: 1px solid #d9e2ec; border-radius: 3mm; background: #f8fafc; padding: 3.5mm 0; }
  .meta > div { padding: 0 5mm; border-left: 1px solid #d9e2ec; min-width: 0; }
  .meta > div:first-child { border-left: none; }
  .cap { color: #52606d; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .3px; }
  .meta .val { margin-top: 2.5mm; font-size: 13.5px; font-weight: 700; color: #102a43; overflow-wrap: anywhere; }
  .meta .val.empty { color: #9aa5b1; }
  .meta .sub { margin-top: 1.5mm; color: #7b8794; font-size: 9.5px; line-height: 1.45; }
  .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 6mm; }
  .card { background: #eef2f7; border-radius: 3mm; padding: 5mm 5.5mm; min-width: 0; }
  .card .title { margin: 1.5mm 0 3mm; font-size: 16px; font-weight: 700; color: #102a43; overflow-wrap: anywhere; }
  .kv { display: grid; grid-template-columns: 30mm 1fr; row-gap: 1.5mm; column-gap: 3mm; }
  .kv .k { color: #7b8794; }
  .kv .v { color: #1f2933; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
  th { color: #52606d; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .3px; text-align: left; padding: 0 2mm 3mm; border-bottom: 1px solid #cbd2d9; }
  td { padding: 3mm 2mm; border-bottom: 1px solid #e4e7eb; vertical-align: top; }
  th:first-child, td:first-child { padding-left: 0; }
  th:last-child, td:last-child { padding-right: 0; }
  tfoot td { border-bottom: none; font-weight: 700; color: #102a43; }
  .no { width: 9mm; color: #52606d; }
  .name { font-weight: 700; font-size: 12.5px; color: #102a43; }
  .spec { color: #7b8794; margin-top: 1mm; }
  .r { text-align: right; white-space: nowrap; }
  .c { text-align: center; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .muted { color: #7b8794; }
  .strong { font-weight: 700; color: #102a43; }
  .ok { color: #18794e; font-weight: 700; }
  .bad { color: #b42318; font-weight: 700; }
  tr { break-inside: avoid; }
  .note { margin-top: 5mm; padding: 3.5mm 5mm; background: #f8fafc; border-left: 1.2mm solid ${PDF_COLOR}; border-radius: 0 2mm 2mm 0; break-inside: avoid; }
  .bottom { display: grid; grid-template-columns: 1fr 44%; gap: 10mm; margin-top: 4mm; break-inside: avoid; }
  .words { margin: 1.5mm 0 4mm; font-style: italic; font-size: 13px; color: #102a43; line-height: 1.4; }
  ol { margin: 2mm 0 0; padding-left: 5mm; }
  ol li { margin-bottom: 1mm; padding-left: 1mm; line-height: 1.4; }
  .sum { display: flex; justify-content: space-between; gap: 4mm; padding: 1.5mm 0; color: #52606d; font-size: 12px; }
  .sum span:last-child { color: #1f2933; }
  .grand { display: flex; justify-content: space-between; align-items: center; gap: 4mm; margin-top: 2mm; padding: 4mm 5mm; border-radius: 2.5mm; background: ${PDF_COLOR}; color: #fff; font-size: 16px; font-weight: 700; break-inside: avoid; }
  .grand-wrap { display: flex; justify-content: flex-end; margin-top: 4mm; }
  .grand-wrap .grand { min-width: 44%; white-space: nowrap; gap: 10mm; }
  .signs { display: grid; gap: 8mm; margin-top: 10mm; break-inside: avoid; }
  .signs.compact { gap: 4mm; margin-top: 5mm; }
  .signs.compact .sign-line { height: 9mm; margin-bottom: 1.5mm; }
  .quote { margin-top: 6mm; padding: 4mm 5mm; border: 1px solid #d9e2ec; border-radius: 3mm; break-inside: avoid; }
  .quote.winner { border: 2px solid ${PDF_COLOR}; background: #f8fafc; }
  .quote-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 5mm; }
  .quote-total { color: #102a43; font-size: 16px; font-weight: 700; white-space: nowrap; }
  .sign-line { height: 15mm; border-bottom: 1px solid #9aa5b1; margin: 0 4mm 3mm 0; }
  .sign-name { font-weight: 700; font-size: 12.5px; color: #102a43; }
  .sign-title, .sign-date { color: #7b8794; margin-top: 1mm; }
  .sign-proof { display: flex; align-items: center; gap: 2mm; min-height: 20mm; margin: 2mm 0; }
  .sign-qr-link { position: relative; display: block; flex: none; width: 18mm; height: 18mm; }
  .sign-qr { display: block; width: 18mm; height: 18mm; }
  .sign-qr-logo { position: absolute; top: 50%; left: 50%; width: 6mm; height: 4mm; padding: .35mm; transform: translate(-50%, -50%); background: #fff; border-radius: .5mm; object-fit: contain; }
  .sign-action { color: #52606d; font-size: 9px; margin-top: 1mm; }
`;

/**
 * The page head: company logo and identity, followed by the document title and number.
 * @param {Object} p
 * @param {Object} p.company - `{ name, address, npwp, phone, logo }`; `logo` is a data URI, printed instead of the
 *   initials square
 * @param {string[]} [p.companyLines] - instead of the address and NPWP lines
 * @param {string[]} p.title - one or more lines of the title
 * @param {string} p.number
 */
const head = ({ company = {}, companyLines, title, number }) => {
  const name = company.name || 'Perusahaan';
  const lines = companyLines || companyLinesOf(company);
  const titles = [].concat(title);
  return `<div class="head">
    <div class="brand">
      ${
        company.logo
          ? `<img class="logo-img" src="${escapeHtml(company.logo)}" alt="">`
          : `<div class="logo">${escapeHtml(initialsOf(name))}</div>`
      }
      <div class="brand-info"><div class="company">${escapeHtml(name)}</div>${lines
    .map((line) => `<div class="company-line">${escapeHtml(line)}</div>`)
    .join('')}</div>
    </div>
    <div class="doc"><h1${titles.length === 1 && titles[0].length > 22 ? ' class="long"' : ''}>${titles
    .map(escapeHtml)
    .join('<br>')}</h1><div class="number">${escapeHtml(number)}</div></div>
  </div>`;
};

/**
 * The box of four key facts.
 * @param {Array<{label: string, value?: string, sub?: string}>} cells - a value missing is printed gray as `empty`
 */
const metaBox = (cells) =>
  `<div class="meta">${cells
    .map(
      ({ label, value, sub, empty = '-' }) =>
        `<div><div class="cap">${escapeHtml(label)}</div><div class="val${blank(value) ? ' empty' : ''}">${escapeHtml(
          blank(value) ? empty : value
        )}</div>${sub ? `<div class="sub">${escapeHtml(sub)}</div>` : ''}</div>`
    )
    .join('')}</div>`;

/** Label and value rows of a card; a row without value is left out. */
const kvRows = (rows) =>
  rows
    .filter(([, value]) => !blank(value))
    .map(([label, value]) => `<div class="k">${escapeHtml(label)}</div><div class="v">${escapeHtml(value)}</div>`)
    .join('');

/** A gray card: caption, big title and label/value rows. */
const card = ({ caption, title, rows = [] }) => `<div class="card">
    <div class="cap">${escapeHtml(caption)}</div>
    <div class="title">${escapeHtml(blank(title) ? '-' : title)}</div>
    <div class="kv">${kvRows(rows)}</div>
  </div>`;

const cards = (...parts) => `<div class="cards">${parts.join('')}</div>`;

/** The vendor card: PIC, email, phone, and (when given) NPWP and bank account. */
const vendorCard = (vendor = {}, { full = true } = {}) =>
  card({
    caption: 'Vendor',
    title: vendor.name,
    rows: [
      ['PIC', vendor.pic],
      ['Email', vendor.email],
      ['Telepon', vendor.phone],
      ...(full
        ? [
            ['NPWP', vendor.npwp],
            ['Rekening', vendor.bank],
          ]
        : []),
    ],
  });

/** A line note with a blue bar (a remark under the table). */
const note = (text) => (blank(text) ? '' : `<div class="note">${escapeHtml(text)}</div>`);

/** Rows of totals: `[label, value]`. */
const sumRows = (rows) =>
  rows
    .map(([label, value]) => `<div class="sum"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`)
    .join('');

const grand = (label, value) =>
  `<div class="grand"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`;

/**
 * The signatures, in as many columns as given.
 * @param {Array<{caption: string, name?: string, title?: string, at?: Date, action?: string, qr?: string, qrLogo?: string, verificationUrl?: string}>} people
 */
const signatures = (people, { compact = false } = {}) =>
  `<div class="signs${compact ? ' compact' : ''}" style="grid-template-columns: repeat(${people.length}, 1fr)">${people
    .map(
      ({ caption, name, title, at, action, qr, qrLogo, verificationUrl }) => `<div>
      <div class="cap">${escapeHtml(caption)}</div>
      ${
        qr
          ? `<div class="sign-proof"><a class="sign-qr-link" href="${escapeHtml(
              verificationUrl || ''
            )}"><img class="sign-qr" src="${escapeHtml(qr)}" alt="QR verifikasi tanda tangan elektronik">${
              qrLogo ? `<img class="sign-qr-logo" src="${escapeHtml(qrLogo)}" alt="">` : ''
            }</a><div class="sign-action">${escapeHtml(action || '')}<br>secara elektronik<br>${escapeHtml(
              moment.tz(at, APP_TIMEZONE).locale('id').format('D MMM YYYY, HH:mm [WIB]')
            )}</div></div>`
          : '<div class="sign-line"></div>'
      }
      <div class="sign-name">${escapeHtml(name || '')}&nbsp;</div>
      <div class="sign-title">${escapeHtml(title || '')}&nbsp;</div>
      <div class="sign-date">Tgl: ${
        at ? escapeHtml(moment.tz(at, APP_TIMEZONE).locale('id').format('D MMM YYYY, HH:mm [WIB]')) : '______________'
      }</div>
    </div>`
    )
    .join('')}</div>`;

/** The whole HTML document around the body. */
const page = (body, title = '') => `<!doctype html>
<html lang="id"><head><meta charset="utf-8">${
  title ? `<title>${escapeHtml(title)}</title>` : ''
}<style>${STYLES}</style></head><body>
${body}
</body></html>`;

const inactiveWatermark = (status, procurementStatus) => {
  if (['CANCELLED', 'VOID'].includes(status)) return 'DIBATALKAN';
  if (status === 'REJECTED' || procurementStatus === 'REJECTED') return 'DITOLAK';
  return '';
};

const watermark = (label) => (label ? `<div class="doc-watermark">${escapeHtml(label)}</div>` : '');

/**
 * Footer of every page (Chromium footer template: inline styles only, it does not see the page CSS).
 * @param {string} number - the document number
 * @param {Date} [printedAt]
 */
const pageFooter = (
  number,
  printedAt = new Date()
) => `<div style="width:100%;margin:0 16mm;padding-top:3mm;border-top:1px solid #e4e7eb;display:flex;justify-content:space-between;font-family:Arial,Helvetica,sans-serif;font-size:9px;color:#9aa5b1;">
  <span>Dicetak ${escapeHtml(longDate(printedAt))} dari Jurnal Accounting</span>
  <span>${escapeHtml(number)} - Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span>
</div>`;

module.exports = {
  PAGE_MARGIN,
  escapeHtml,
  longDate,
  qty,
  moneyOf,
  initialsOf,
  companyLinesOf,
  head,
  metaBox,
  card,
  cards,
  vendorCard,
  note,
  sumRows,
  grand,
  signatures,
  page,
  inactiveWatermark,
  watermark,
  pageFooter,
};
