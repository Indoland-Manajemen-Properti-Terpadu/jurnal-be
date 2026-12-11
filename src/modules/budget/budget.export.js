const ExcelJS = require('exceljs');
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
  `\ufeff${[headers, ...report.rows.map(values)].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;

const toXlsx = async (report) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Anggaran ${report.year}`);
  sheet.addRow(headers);
  report.rows.forEach((row) => sheet.addRow(values(row)));
  sheet.columns = [18, 38, 12, 22, 22, 22].map((width) => ({ width }));
  [4, 5, 6].forEach((column) => {
    sheet.getColumn(column).numFmt = excelMoneyFormat(report.precision);
  });
  sheet.getRow(1).font = { bold: true };
  return workbook.xlsx.writeBuffer();
};

const toPdf = (report) => {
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
  return htmlToPdf(`<html><head><style>body{font-family:Arial,sans-serif;font-size:10px;color:#172554}
    h1{font-size:18px}table{width:100%;border-collapse:collapse}th,td{padding:6px;border-bottom:1px solid #ddd;text-align:left}
    th{background:#eef3fb}</style></head><body><h1>${escapeHtml(report.name)} — ${report.year}</h1>
    <table><thead><tr>${headers
      .map((header) => `<th>${header}</th>`)
      .join('')}</tr></thead><tbody>${body}</tbody></table></body></html>`);
};

module.exports = { toCsv, toXlsx, toPdf };
