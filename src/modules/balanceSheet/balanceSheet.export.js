/**
 * Exports of the balance sheet: PDF (also used for print), Excel and CSV. All of them show the rows of
 * `balanceSheet.rows.js`, so they match the report on screen. Amounts use the precision of the site (`report.precision`).
 */
const ExcelJS = require('exceljs');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatSignedMoney, excelSignedMoneyFormat } = require('../../utils/money');
const { ROW, buildRows, columnsOf, periodLabel, formatPercent, footerNote } = require('./balanceSheet.rows');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fileName = (report, ext) => `neraca-${report.endDate}.${ext}`;
const { withReportTags } = require('../../utils/reportTagText');

const taggedPeriod = (report) => withReportTags(periodLabel(report), report);

/** Negative amounts in brackets, zero as a dash: `(27.522.500,00)`. */
const formatAmount = (value, precision, negativeFormat) => {
  if (value === null || value === undefined) return '';
  if (value === 0) return '-';
  return formatSignedMoney(value, precision, negativeFormat);
};

const cellText = (column, amounts, precision, negativeFormat) => {
  if (!amounts || amounts[column.key] === undefined) return '';
  if (column.key === 'changePercent') return formatPercent(amounts.changePercent);
  return formatAmount(amounts[column.key], precision, negativeFormat);
};

const isNegative = (column, amounts) => Boolean(amounts) && column.key !== 'changePercent' && amounts[column.key] < 0;

const toHtml = (report, companyName) => {
  const columns = columnsOf(report);
  const span = columns.length + 2;
  const body = buildRows(report)
    .map((row) => {
      if (row.type === ROW.BLANK) return `<tr class="blank"><td colspan="${span}">&nbsp;</td></tr>`;
      const cells = columns
        .map((column) => {
          const css = [
            'right',
            column.key === 'changePercent' ? 'percent' : '',
            isNegative(column, row.amounts) ? 'neg' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `<td class="${css}">${escapeHtml(
            cellText(column, row.amounts, report.precision, report.negativeFormat)
          )}</td>`;
        })
        .join('');
      return `<tr class="${row.type}"><td class="code">${escapeHtml(row.code)}</td><td style="padding-left: ${
        8 + (row.depth || 0) * 14
      }px">${escapeHtml(row.label)}</td>${cells}</tr>`;
    })
    .join('');
  const head = columns.map((column) => `<th class="right">${escapeHtml(column.title)}</th>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #111; margin: 0; }
  ${REPORT_PDF_HEADER_STYLES}
  table { width: 100%; border-collapse: collapse; }
  th { background: #1e4096; color: #fff; padding: 8px 8px; text-align: left; }
  th.right, td.right { text-align: right; }
  td { padding: 6px 8px; border-bottom: 1px solid #e6e9f0; }
  td.code { color: #5b6473; width: 70px; }
  td.percent { color: #5b6473; font-size: 10px; }
  td.neg { color: #b42318; }
  tr.section td { background: #dbe5f8; color: ${PDF_COLOR}; font-weight: bold; font-size: 13px; }
  tr.group td, tr.head td, tr.category td { color: ${PDF_COLOR}; }
  tr.group td { background: #f1f5fd; font-weight: bold; }
  tr.head td { font-weight: bold; }
  tr.total td { background: #f1f5fd; color: ${PDF_COLOR}; font-weight: bold; border-top: 2px solid #1e4096; }
  tr.grand td { background: ${PDF_COLOR}; color: #fff; font-weight: bold; font-size: 13px; border-bottom: 3px solid #1e4096; }
  tr.blank td { border: none; padding: 5px; }
  .note { color: #5b6473; font-style: italic; font-size: 10px; margin-top: 10px; }
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(companyName || '', report.title || 'Neraca', taggedPeriod(report))}
<div class="content">
<table><thead><tr><th>Kode</th><th>Akun</th>${head}</tr></thead><tbody>${body}</tbody></table>
<div class="note">${escapeHtml(footerNote(report))}</div>
</div></body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), reportPdfOptions(companyName, report.title || 'Neraca', taggedPeriod(report)));

const ARGB = {
  brand: 'FF14327A',
  header: 'FF244496',
  section: 'FFDBE5F8',
  group: 'FFF1F5FD',
  white: 'FFFFFFFF',
  text: 'FF14327A',
  note: 'FF5B6473',
};
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** @returns {Promise<Buffer>} */
const toXlsx = async (report, companyName, exportedAt = new Date()) => {
  const columns = columnsOf(report);
  const lastColumn = columns.length + 2;
  const money = excelSignedMoneyFormat(report.precision, report.negativeFormat);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(report.title || 'Neraca', {
    views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
  });
  sheet.columns = [
    { width: 16 },
    { width: 46 },
    ...columns.map((column) => ({ width: column.key === 'changePercent' ? 10 : 20 })),
  ];

  const band = (rowNumber, value, style) => {
    sheet.mergeCells(rowNumber, 1, rowNumber, lastColumn);
    const cell = sheet.getCell(rowNumber, 1);
    cell.value = value;
    cell.font = style.font;
    for (let c = 1; c <= lastColumn; c += 1) sheet.getCell(rowNumber, c).fill = fill(style.argb);
    if (style.height) sheet.getRow(rowNumber).height = style.height;
  };
  band(1, companyName || '', { font: { bold: true, size: 18, color: { argb: ARGB.white } }, argb: ARGB.brand, height: 30 });
  band(2, report.title || 'Neraca', { font: { size: 13, color: { argb: ARGB.white } }, argb: ARGB.brand, height: 22 });
  band(3, taggedPeriod(report), { font: { italic: true, color: { argb: ARGB.text } }, argb: ARGB.section, height: 20 });

  const header = sheet.getRow(5);
  header.values = ['Kode', 'Akun', ...columns.map((column) => column.title)];
  header.height = 22;
  header.eachCell((cell, colNumber) => {
    Object.assign(cell, {
      fill: fill(ARGB.header),
      font: { bold: true, color: { argb: ARGB.white } },
      alignment: { horizontal: colNumber > 2 ? 'right' : 'left', vertical: 'middle' },
    });
  });

  buildRows(report).forEach((row) => {
    const excelRow = sheet.addRow([]);
    if (row.type === ROW.BLANK) return;
    excelRow.getCell(1).value = row.code || '';
    excelRow.getCell(2).value = row.label;
    excelRow.getCell(2).alignment = { indent: row.depth || 0 };
    columns.forEach((column, index) => {
      const cell = excelRow.getCell(index + 3);
      const value = row.amounts ? row.amounts[column.key] : undefined;
      if (value === undefined || value === null) return;
      cell.value = column.key === 'changePercent' ? value / 100 : value;
      cell.numFmt = column.key === 'changePercent' ? '+0%;-0%;0%' : money;
      cell.alignment = { horizontal: 'right' };
    });
    const bold = [ROW.SECTION, ROW.GROUP, ROW.HEAD, ROW.TOTAL, ROW.GRAND].includes(row.type);
    for (let c = 1; c <= lastColumn; c += 1) {
      const cell = excelRow.getCell(c);
      if (row.type === ROW.SECTION) cell.fill = fill(ARGB.section);
      if (row.type === ROW.GROUP || row.type === ROW.TOTAL) cell.fill = fill(ARGB.group);
      if (row.type === ROW.GRAND) cell.fill = fill(ARGB.brand);
      const color = row.type === ROW.GRAND ? ARGB.white : ARGB.text;
      cell.font = { bold, ...(bold ? { color: { argb: color } } : {}) };
      if (row.type === ROW.TOTAL) cell.border = { top: { style: 'medium', color: { argb: ARGB.header } } };
    }
  });

  sheet.addRow([]);
  const noteRow = sheet.addRow([footerNote(report, exportedAt)]);
  sheet.mergeCells(noteRow.number, 1, noteRow.number, lastColumn);
  noteRow.getCell(1).font = { italic: true, size: 9, color: { argb: ARGB.note } };

  return workbook.xlsx.writeBuffer();
};

/** @returns {Promise<string>} UTF-8 with a BOM so Excel reads it right; amounts are plain numbers */
const toCsv = (report, companyName) =>
  new Promise((resolve, reject) => {
    const columns = columnsOf(report);
    const rows = [
      [safeCsvCell(companyName || '')],
      [report.title || 'Neraca'],
      [taggedPeriod(report)],
      [],
      ['Kode', 'Akun', ...columns.map((column) => column.title)],
      ...buildRows(report)
        .filter((row) => row.type !== ROW.BLANK)
        .map((row) => [
          safeCsvCell(row.code),
          safeCsvCell(`${'  '.repeat(row.depth || 0)}${row.label}`),
          ...columns.map((column) => {
            const value = row.amounts ? row.amounts[column.key] : undefined;
            if (value === undefined || value === null) return '';
            return column.key === 'changePercent' ? value : value.toFixed(report.precision);
          }),
        ]),
      [footerNote(report)],
    ];
    stringify(rows, { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(String.fromCharCode(0xfeff) + output)
    );
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName, formatAmount };
