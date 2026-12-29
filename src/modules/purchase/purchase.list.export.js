/* ExcelJS cell objects are intentionally styled in place. */
/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { stringify } = require('csv');
const { formatMoney, excelMoneyFormat } = require('../../utils/money');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { REPORT_PDF_HEADER_STYLES, reportPdfHeaderHtml, reportPdfOptions } = require('../../utils/reportPdfLayout');
const { reportPdfFooterTemplate } = require('../../utils/reportPdfFooter');
const { dateLabel } = require('./purchase.list.calc');

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])
  );
const exportedLine = (report) => `Diekspor ${dateLabel(report.exportedAt)} dari Jurnal Accounting`;
const periodLine = (report) =>
  [report.period, `${report.count} dokumen sesuai filter`, report.foot.length ? 'Dalam rupiah' : '']
    .filter(Boolean)
    .join(' - ');
const cellText = (value, column, report) => {
  if (column.type === 'date' && value) return dateLabel(value);
  return column.type === 'money' && typeof value === 'number' ? formatMoney(value, report.precision) : String(value ?? '');
};

/** Landscape report with the company identity and table header repeated on every page. */
const toHtml = (report, company = {}) => {
  const renderRow = (row, total = false) =>
    `<tr${total ? ' class="total"' : ''}>${row
      .map(
        (value, index) =>
          `<td class="${report.columns[index].type === 'money' ? 'money' : ''}">${
            escapeHtml(cellText(value, report.columns[index], report)) || (total ? '' : '-')
          }</td>`
      )
      .join('')}</tr>`;
  // Match the prototype: reserve readable widths for document numbers, dates, money and vendor references.
  const fixed = report.columns.map((c, index) => {
    if (index === 0) return 118;
    if (c.label === 'NO. INVOICE VENDOR') return 96;
    if (c.type === 'date') return 63;
    return c.type === 'money' ? 86 : 0;
  });
  const flexible = 762 - fixed.reduce((n, width) => n + width, 0);
  const weight = report.columns.reduce((n, c, index) => n + (fixed[index] ? 0 : c.width), 0);
  const widths = report.columns.map((c, index) => fixed[index] || (flexible * c.width) / weight);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    ${REPORT_PDF_HEADER_STYLES}
    @page { size: A4 landscape; }
    body { margin:0;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt;color:#101c32; }
    table { width:100%;border-collapse:collapse;table-layout:fixed; }
    thead { display:table-header-group; }
    th,td { padding:6px 5px;text-align:left;vertical-align:top;white-space:pre-line;overflow-wrap:anywhere; }
    th { background:#1b4399;color:white;font-size:7.5pt;font-weight:normal; }
    td { border-bottom:1px solid #dbe5f2; }
    td:first-child { color:#053079; }
    .money { text-align:right;white-space:nowrap; }
    tr { break-inside:avoid; }
    tr.total td { background:#eef4ff;color:#053079;border-bottom:1px solid #053079; }
  </style></head><body>
    ${reportPdfHeaderHtml(company, report.title, periodLine(report), 'Pembelian')}
    <table><colgroup>${widths.map((width) => `<col style="width:${width}pt">`).join('')}</colgroup>
    <thead><tr>${report.columns
      .map((c) => `<th${c.type === 'money' ? ' class="money"' : ''}>${escapeHtml(c.label)}</th>`)
      .join('')}</tr></thead>
    <tbody>${report.rows.map((row) => renderRow(row)).join('')}${report.foot
    .map((row) => renderRow(row, true))
    .join('')}</tbody></table>
  </body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, company) =>
  htmlToPdf(toHtml(report, company), {
    ...reportPdfOptions(company, report.title, periodLine(report), 'Pembelian'),
    landscape: true,
    footerTemplate: reportPdfFooterTemplate(
      'Jurnal Accounting',
      `${report.sheet} - Diekspor ${dateLabel(report.exportedAt)}`
    ),
  });

const fill = (color) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${color}` } });

/** Styled cells, real Excel dates and numbers, multiline PV details, and the same report totals. */
const toXlsx = async (report, company = {}) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Jurnal Accounting';
  const sheet = workbook.addWorksheet(report.sheet.slice(0, 31), {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '12:12',
      horizontalCentered: true,
    },
  });
  sheet.columns = [{ width: 1.6 }, ...report.columns.map((c) => ({ width: c.width })), { width: 1.6 }];
  const last = report.columns.length + 1;
  const band = (number, value, size, height, bold = false, color = '053079') => {
    sheet.mergeCells(number, 2, number, last);
    const cell = sheet.getCell(number, 2);
    cell.value = value;
    cell.font = { name: 'Calibri', size, bold, color: { argb: `FF${color}` } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    sheet.getRow(number).height = height;
    return cell;
  };
  band(1, company.name || '', 13, 24, true);
  band(2, company.address || '', 9, 15, false, '64748B');
  band(3, '', 10, 7).border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
  band(5, report.title, 16, 30, true);
  band(6, `${report.count} dokumen sesuai filter`, 10, 20, true, '0F172A');
  band(7, '', 10, 6).border = { bottom: { style: 'medium', color: { argb: 'FF053079' } } };
  report.meta.forEach(([label, value], i) => {
    const start = Math.floor((i * report.columns.length) / report.meta.length) + 2;
    const end = Math.floor(((i + 1) * report.columns.length) / report.meta.length) + 1;
    [9, 10].forEach((row) => {
      if (end > start) sheet.mergeCells(row, start, row, end);
    });
    sheet.getCell(9, start).value = label;
    sheet.getCell(10, start).value = value;
    [9, 10].forEach((row) => {
      const cell = sheet.getCell(row, start);
      cell.font = {
        name: 'Calibri',
        size: row === 9 ? 8 : 10,
        bold: true,
        color: { argb: row === 9 ? 'FF64748B' : 'FF0F172A' },
      };
      cell.fill = fill('F8FAFC');
      cell.border = {
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        [row === 9 ? 'top' : 'bottom']: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      cell.alignment = { wrapText: true, vertical: row === 9 ? 'bottom' : 'top', indent: 1 };
    });
  });
  sheet.getRow(9).height = 22;
  sheet.getRow(10).height = 25;
  sheet.getRow(12).values = ['', ...report.columns.map((c) => c.label)];
  sheet.getRow(12).height = 28;
  report.columns.forEach((column, index) =>
    Object.assign(sheet.getCell(12, index + 2), {
      fill: fill('F1F5F9'),
      font: { name: 'Calibri', size: 8, bold: true, color: { argb: 'FF64748B' } },
      alignment: { wrapText: true, vertical: 'middle', horizontal: column.type === 'money' ? 'right' : 'left', indent: 1 },
    })
  );
  const moneyFormat = excelMoneyFormat(report.precision);
  [...report.rows, ...report.foot].forEach((values, index) => {
    const total = index >= report.rows.length;
    const row = sheet.addRow([
      '',
      ...values.map((value, i) => (report.columns[i].type === 'date' && value ? new Date(`${value}T00:00:00Z`) : value)),
    ]);
    let lines = 1;
    report.columns.forEach((c, i) => {
      const cell = row.getCell(i + 2);
      cell.font = { name: 'Calibri', size: 10, bold: total || i === 0, color: { argb: 'FF0F172A' } };
      cell.alignment = { wrapText: true, vertical: 'top', horizontal: c.type === 'money' ? 'right' : 'left', indent: 1 };
      cell.border = { [total ? 'top' : 'bottom']: { style: 'thin', color: { argb: total ? 'FFCBD5E1' : 'FFE2E8F0' } } };
      if (c.type === 'money') cell.numFmt = `"Rp "${moneyFormat};-"Rp "${moneyFormat}`;
      if (c.type === 'date') cell.numFmt = 'd mmm yyyy';
      const count = String(values[i] || '')
        .split('\n')
        .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / Math.max(1, c.width - 3))), 0);
      lines = Math.max(lines, count);
    });
    row.height = 8 + lines * 14;
  });
  sheet.addRow([]);
  sheet.addRow([]);
  const footer = sheet.addRow(['', exportedLine(report)]);
  const rightWidth = Math.min(8, Math.max(1, Math.floor(report.columns.length / 3)));
  sheet.mergeCells(footer.number, 2, footer.number, last - rightWidth);
  footer.getCell(last - rightWidth + 1).value = report.sheet;
  if (rightWidth > 1) sheet.mergeCells(footer.number, last - rightWidth + 1, footer.number, last);
  footer.eachCell((cell, column) => {
    if (column === 1) return;
    cell.font = { name: 'Calibri', size: 8, color: { argb: 'FF94A3B8' } };
    cell.border = { top: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
    cell.alignment = { vertical: 'middle', horizontal: column > last - rightWidth ? 'right' : 'left' };
  });
  footer.height = 18;
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

/** UTF-8 BOM CSV preserves metadata, multiline voucher details and the identical data/summary rows. */
const toCsv = (report, company = {}) =>
  new Promise((resolve, reject) => {
    const rows = [
      [company.name || ''],
      [company.address || ''],
      [],
      [report.title],
      [`${report.count} dokumen sesuai filter`],
      [],
      report.meta.map(([label]) => label),
      report.meta.map(([, value]) => value),
      [],
      report.columns.map((c) => c.label),
      ...report.rows,
      ...report.foot,
      [],
      [exportedLine(report)],
      [report.sheet],
    ];
    stringify(
      rows.map((row) => row.map(safeCsvCell)),
      { bom: true, record_delimiter: '\r\n' },
      (error, csv) => (error ? reject(error) : resolve(Buffer.from(csv)))
    );
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv };
