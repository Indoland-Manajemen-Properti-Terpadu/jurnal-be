const ExcelJS = require('exceljs');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { formatMoney, excelMoneyFormat } = require('../../utils/money');
const { safeCsvCell } = require('../../utils/safeCsvCell');

const headers = ['Akun', 'Nama akun', 'Bulan', 'Anggaran', 'Realisasi', 'Selisih'];
const values = (row) => [row.accountNumber, row.accountName, row.month, row.planned, row.actual, row.variance];
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const csvCell = (value) => `"${String(safeCsvCell(value)).replace(/"/g, '""')}"`;

const toCsv = (report) =>
  `\ufeff${[
    ...(report.tagNote ? [[`Tag: ${report.tagLabels.join(', ')}`, report.tagNote]] : []),
    headers,
    ...report.rows.map(values),
  ]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')}`;

const toXlsx = async (report) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Anggaran ${report.year}`);
  if (report.tagNote) sheet.addRow([`Tag: ${report.tagLabels.join(', ')}`, report.tagNote]);
  sheet.addRow(headers);
  report.rows.forEach((row) => sheet.addRow(values(row)));
  sheet.columns = [18, 38, 12, 22, 22, 22].map((width) => ({ width }));
  [4, 5, 6].forEach((column) => {
    sheet.getColumn(column).numFmt = excelMoneyFormat(report.precision);
  });
  sheet.getRow(1).font = { bold: true };
  return workbook.xlsx.writeBuffer();
};

const toPdf = (report, company) => {
  const body = report.rows
    .map(
      (row) =>
        `<tr>${[
          row.accountNumber,
          row.accountName,
          row.month,
          ...[row.planned, row.actual, row.variance].map((value) => formatMoney(value, report.precision)),
        ]
          .map((value) => `<td>${escapeHtml(value)}</td>`)
          .join('')}</tr>`
    )
    .join('');
  return htmlToPdf(
    `<html><head><style>body{font-family:Arial,sans-serif;font-size:10px;color:#172554}
    h1{font-size:18px}table{width:100%;border-collapse:collapse}th,td{padding:6px;border-bottom:1px solid #ddd;text-align:left}
    th{background:#eef3fb}${REPORT_PDF_HEADER_STYLES}${REPORT_PDF_THEME_STYLES}</style></head><body>${reportPdfHeaderHtml(
      company,
      report.name,
      String(report.year)
    )}<div class="content">${
      report.tagNote ? `<p>${escapeHtml(`Tag: ${report.tagLabels.join(', ')}`)}. ${escapeHtml(report.tagNote)}</p>` : ''
    }
    <table><thead><tr>${headers
      .map((header) => `<th>${header}</th>`)
      .join('')}</tr></thead><tbody>${body}</tbody></table></div></body></html>`,
    reportPdfOptions(company, report.name, String(report.year))
  );
};

module.exports = { toCsv, toXlsx, toPdf };
