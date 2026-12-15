const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const reportPdfFooterTemplate = (companyName, title = '') =>
  `<div style="font-family:Arial,sans-serif;font-size:8px;color:#64748b;width:100%;padding:4px 10mm 0;border-top:1px solid #dbe5f8;box-sizing:border-box">` +
  `<table style="width:100%;border-collapse:collapse"><tr><td>${escapeHtml(companyName)}</td>` +
  `<td style="text-align:right">${escapeHtml(
    title
  )} · Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></td></tr></table></div>`;

module.exports = { reportPdfFooterTemplate };
