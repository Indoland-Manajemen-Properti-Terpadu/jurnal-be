const { PDF_COLOR } = require('../constant/pdf');
const { reportPdfFooterTemplate } = require('./reportPdfFooter');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const identityOf = (company) => (typeof company === 'string' ? { name: company } : company || { name: '' });
const REPORT_PDF_HEADER_STYLES = `
  @page { size: A4; margin: 10mm 14mm 16mm; }
  .banner { color:${PDF_COLOR};background:white;padding:0; }
  .report-brand { display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:74px;padding-bottom:12px;border-bottom:1px solid #cbdaf2; }
  .report-brand-logo {max-width:210px;max-height:70px;object-fit:contain;object-position:left center;}
  .report-brand-identity {margin-left:auto;text-align:right;max-width:60%;font-size:10px;line-height:1.45;white-space:pre-line;}
  .report-brand-name {font-size:14px;font-weight:bold;}
  .report-brand-address {font-size:10px;color:${PDF_COLOR};}
  .report-brand-caption {font-size:9px;color:#64748b;}
  .report-title {font-size:18px;font-weight:bold;text-transform:uppercase;text-align:center;margin:14px 0 4px;}
  .period {color:${PDF_COLOR};background:white;text-align:center;font-weight:bold;font-style:normal;font-size:11px;padding:0 0 14px;border-bottom:2px solid ${PDF_COLOR};}
  .content {padding:14px 0 0;}
`;
const REPORT_PDF_THEME_STYLES = `
  body {margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:${PDF_COLOR};}
  table {width:100%;border-collapse:collapse;font-size:inherit;}
  thead th, tr.head th {background:${PDF_COLOR};color:white;border-bottom:0;}
  td {border-bottom:1px solid #cbdaf2;}
  tr.section td, tr.category td {background:#cdddFA;color:${PDF_COLOR};font-weight:bold;}
  tr.subtotal td, tr.total td, tr.profit td, tr.grand td {background:#e7efff;color:${PDF_COLOR};font-weight:bold;border-top:1px solid ${PDF_COLOR};}
  td.minus, td.negative, tr.grand td.minus, tr.total td.minus, tr.profit td.minus {color:#c00000;}
  tr {break-inside:avoid;} thead {display:table-header-group;}
  tr.section, tr.category, tr.account, tr.opening, tr.journal, tr.journal-header {break-after:avoid;page-break-after:avoid;}
`;
const reportPdfHeaderHtml = (company, title, period, section = 'Laporan keuangan') => {
  const identity = identityOf(company);
  const logo = /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(identity.logo || '')
    ? `<img class="report-brand-logo" src="${identity.logo}" alt="${escapeHtml(identity.name)}">`
    : '';
  return `<div class="banner"><div class="report-brand">${logo}<div class="report-brand-identity"><div class="report-brand-name">${escapeHtml(
    identity.name
  )}</div><div class="report-brand-address">${escapeHtml(
    identity.address
  )}</div><div class="report-brand-caption">${escapeHtml(section)}</div></div></div><div class="report-title">${escapeHtml(
    title
  )}</div></div><div class="period">${escapeHtml(period)}</div>`;
};
const reportPdfOptions = (company, title, period, section) => ({
  format: 'A4',
  margin: { top: '60mm', right: '14mm', bottom: '16mm', left: '14mm' },
  headerTemplate: `<style>${REPORT_PDF_HEADER_STYLES}</style><div style="width:100%;padding:5mm 14mm 0;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;color:${PDF_COLOR};">${reportPdfHeaderHtml(
    company,
    title,
    period,
    section
  )}</div>`,
  footerTemplate: reportPdfFooterTemplate(identityOf(company).name, title),
});
module.exports = { REPORT_PDF_HEADER_STYLES, REPORT_PDF_THEME_STYLES, reportPdfHeaderHtml, reportPdfOptions };
