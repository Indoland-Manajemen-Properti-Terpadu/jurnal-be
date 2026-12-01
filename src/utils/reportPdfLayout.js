const { PDF_COLOR } = require('../constant/pdf');
const { reportPdfFooterTemplate } = require('./reportPdfFooter');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const REPORT_PDF_HEADER_STYLES = `
  @page { margin: 0; }
  .banner { background: ${PDF_COLOR}; color: #fff; padding: 36px 48px 28px; }
  .banner b { font-size: 24px; display: block; margin-bottom: 6px; }
  .banner span { font-size: 16px; }
  .period { background: #dbe5f8; color: ${PDF_COLOR}; font-style: italic; font-size: 13px; padding: 12px 48px; }
  .content { padding: 18px 48px 24px; }
`;

const reportPdfHeaderHtml = (companyName, title, period) =>
  `<div class="banner"><b>${escapeHtml(companyName)}</b><span>${escapeHtml(title)}</span></div>` +
  `<div class="period">${escapeHtml(period)}</div>`;

const reportPdfOptions = (companyName, title, period) => ({
  format: 'A4',
  margin: { top: '10mm', right: '14mm', bottom: '16mm', left: '14mm' },
  footerTemplate: reportPdfFooterTemplate(companyName),
  continuationHeader: { companyName: companyName || '', title, period },
});

module.exports = { REPORT_PDF_HEADER_STYLES, reportPdfHeaderHtml, reportPdfOptions };
