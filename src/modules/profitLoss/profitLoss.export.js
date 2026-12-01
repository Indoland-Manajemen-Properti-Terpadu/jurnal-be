/**
 * Exports of the income statement (§5.6 of the specification): the file follows the screen — mode Rinci / Ringkas and
 * "Sembunyikan saldo nol" are applied, the search box is not. Amounts are shown without "Rp", thousands separated by a
 * dot, an amount opposite to the normal balance in parentheses, zero as "–".
 */
const moment = require('moment');
const ExcelJS = require('exceljs');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { REPORT_PDF_HEADER_STYLES, reportPdfHeaderHtml, reportPdfOptions } = require('../../utils/reportPdfLayout');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { PDF_COLOR } = require('../../constant/pdf');
const {
  formatSignedMoney,
  excelSignedMoneyFormat,
  roundMoney,
  normalizeNegativeFormat,
  NEGATIVE_FORMAT,
} = require('../../utils/money');
const { buildStatementRows, STATEMENT_ROW, longDay } = require('./profitLoss.calc');

const TITLE = 'Laba Rugi';
const ZERO = '–';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Footnote of §5.6, naming how many journals the report was built from and how a negative amount is written. */
const footnoteOf = (statement, negativeFormat) => {
  const sign = normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? 'bertanda minus' : 'dalam kurung';
  return `Dihitung dari ${statement.journal_count} jurnal antara ${longDay(statement.from)} dan ${longDay(
    statement.to
  )}. Angka ${sign} berarti berlawanan dari saldo normal. Diekspor ${longDay(new Date())}.`;
};

/** Rows, columns and heading lines of one export, from the statement of the report. */
const layoutOf = (report, { mode = 'rinci', hideZero = true } = {}) => {
  const { current: statement, compare } = report.statement;
  const rows = buildStatementRows({ statement, compare, mode, hideZero });
  const period = `${longDay(statement.from)} s.d. ${longDay(statement.to)}`;
  return {
    statement,
    compare,
    rows,
    precision: report.precision,
    negativeFormat: report.negativeFormat,
    columns: compare
      ? ['Kode', 'Akun', statement.label, compare.label, 'Perubahan', '%']
      : ['Kode', 'Akun', statement.label],
    heading: [
      report.companyName || '',
      TITLE,
      compare ? `${period} dibandingkan ${longDay(compare.from)} s.d. ${longDay(compare.to)}` : period,
    ],
    footnote: footnoteOf(statement, report.negativeFormat),
  };
};

/** @returns {string} the amount as the report shows it: `1.878.378,00`, `(91.000,00)` or `-91.000,00`, `–` for zero */
const display = (value, precision, negativeFormat) => {
  if (value === null || value === undefined) return '';
  if (!roundMoney(value, precision)) return ZERO;
  return formatSignedMoney(value, precision, negativeFormat);
};

/** @returns {string} the change in percent: `12,5%`, `(8,3%)` or `-8,3%`, empty when the comparison is 0 (as on screen) */
const displayPercent = (value, negativeFormat) => {
  if (value === null || value === undefined) return '';
  const percent = Math.round(value * 1000) / 10;
  if (!percent) return ZERO;
  const text = `${Math.abs(percent).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
  if (percent > 0) return text;
  return normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? `-${text}` : `(${text})`;
};

/** The cells of a row after Kode and Akun, as text. */
const amountCells = (row, { precision, negativeFormat, compare }) => {
  const cells = [display(row.amount, precision, negativeFormat)];
  if (!compare) return cells;
  return [
    ...cells,
    display(row.compare, precision, negativeFormat),
    display(row.change, precision, negativeFormat),
    displayPercent(row.percent, negativeFormat),
  ];
};

const fileName = (report, ext) =>
  `laba-rugi-${moment(report.statement.current.from).format('YYYY-MM-DD')}_${moment(report.statement.current.to).format(
    'YYYY-MM-DD'
  )}.${ext}`;

const toHtml = (report, options) => {
  const layout = layoutOf(report, options);
  const [company, title, period] = layout.heading;
  const body = layout.rows
    .map((row) => {
      if (row.type === STATEMENT_ROW.SECTION) {
        return `<tr class="section"><td colspan="${layout.columns.length}">${escapeHtml(row.label)}</td></tr>`;
      }
      const cells = amountCells(row, layout);
      const code = row.type === STATEMENT_ROW.ACCOUNT ? row.code : '';
      return `<tr class="${row.type}"><td>${escapeHtml(code)}</td><td>${escapeHtml(row.label)}</td>${cells
        .map((cell) => `<td class="right${/^[(-]/.test(cell) ? ' minus' : ''}">${escapeHtml(cell)}</td>`)
        .join('')}</tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #111; margin: 0; }
  ${REPORT_PDF_HEADER_STYLES}
  table { width: 100%; border-collapse: collapse; }
  thead th { background: ${PDF_COLOR}; color: #fff; padding: 5px 8px; text-align: left; }
  thead th.right { text-align: right; }
  td { padding: 3px 8px; border-bottom: 1px solid #eee; }
  .right { text-align: right; } .minus { color: #c0392b; }
  tr.section td { font-weight: bold; background: #eef2fa; }
  tr.total td { font-weight: bold; }
  tr.result td { font-weight: bold; background: #e3eaf8; }
  tr.grand td { font-weight: bold; background: ${PDF_COLOR}; color: #fff; }
  tr.grand td.minus { color: #ffb3a7; }
  .note { margin-top: 10px; font-size: 9px; color: #555; }
</style></head><body>
${reportPdfHeaderHtml(company, title, period)}
<div class="content">
<table><thead><tr>${layout.columns
    .map((column, index) => `<th class="${index > 1 ? 'right' : ''}">${escapeHtml(column)}</th>`)
    .join('')}</tr></thead><tbody>${body}</tbody></table>
<p class="note">${escapeHtml(layout.footnote)}</p>
</div>
</body></html>`;
};

/** @returns {Promise<Buffer>} A4 portrait, the table header repeated on every page, "Halaman x dari y" in the footer */
const toPdf = (report, options) =>
  htmlToPdf(toHtml(report, options), reportPdfOptions(report.companyName, TITLE, layoutOf(report, options).heading[2]));

/** @returns {Promise<Buffer>} */
const toXlsx = async (report, options) => {
  const layout = layoutOf(report, options);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(TITLE, { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }] });
  const lastColumn = layout.columns.length;
  sheet.columns = [{ width: 14 }, { width: 48 }, ...layout.columns.slice(2).map(() => ({ width: 19 }))];
  const colors = { brand: 'FF14327A', header: 'FF244496', section: 'FFDBE5F8', group: 'FFF1F5FD', white: 'FFFFFFFF' };
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const band = (value, font, color, height) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, lastColumn);
    row.height = height;
    row.getCell(1).font = font;
    for (let column = 1; column <= lastColumn; column += 1) row.getCell(column).fill = fill(color);
  };
  band(layout.heading[0], { bold: true, size: 18, color: { argb: colors.white } }, colors.brand, 30);
  band(layout.heading[1], { size: 13, color: { argb: colors.white } }, colors.brand, 22);
  band(layout.heading[2], { italic: true, color: { argb: colors.brand } }, colors.section, 20);
  sheet.addRow([]);
  const header = sheet.addRow(layout.columns);
  header.height = 22;
  header.eachCell((cell, index) => {
    Object.assign(cell, {
      fill: fill(colors.header),
      font: { bold: true, color: { argb: colors.white } },
      alignment: { horizontal: index > 2 ? 'right' : 'left', vertical: 'middle' },
    });
  });

  // numbers as numbers: negative in red (parentheses or minus, as the site wants), zero as "-" (§5.6)
  const money = excelSignedMoneyFormat(layout.precision, layout.negativeFormat);
  const minus = normalizeNegativeFormat(layout.negativeFormat) === NEGATIVE_FORMAT.MINUS;
  const percentFormat = minus ? '0.0"%";[Red]-0.0"%";"-"' : '0.0"%";[Red](0.0"%");"-"';
  layout.rows.forEach((row) => {
    if (row.type === STATEMENT_ROW.BLANK) {
      sheet.addRow([]);
      return;
    }
    if (row.type === STATEMENT_ROW.SECTION) {
      const section = sheet.addRow([safeCsvCell(row.label)]);
      sheet.mergeCells(section.number, 1, section.number, lastColumn);
      for (let column = 1; column <= lastColumn; column += 1) {
        section.getCell(column).fill = fill(colors.section);
        section.getCell(column).font = { bold: true, color: { argb: colors.brand } };
      }
      return;
    }

    const amounts = [row.amount, row.compare, row.change];
    const values = layout.compare ? amounts : amounts.slice(0, 1);
    const rowValues = [row.type === STATEMENT_ROW.ACCOUNT ? safeCsvCell(row.code) : '', safeCsvCell(row.label)];
    values.forEach((value) =>
      rowValues.push(value === null || value === undefined ? '' : roundMoney(value, layout.precision))
    );
    if (layout.compare) rowValues.push(row.percent === null ? '' : Math.round(row.percent * 1000) / 10);
    const excelRow = sheet.addRow(rowValues);
    excelRow.getCell(2).alignment = { indent: row.depth || 0 };
    rowValues.slice(2).forEach((value, index) => {
      if (typeof value !== 'number') return;
      const cell = excelRow.getCell(index + 3);
      cell.numFmt = layout.compare && index === rowValues.length - 3 ? percentFormat : money;
      cell.alignment = { horizontal: 'right' };
    });
    const emphasis = [STATEMENT_ROW.TOTAL, STATEMENT_ROW.RESULT].includes(row.type);
    const grand = row.type === STATEMENT_ROW.GRAND;
    for (let column = 1; column <= lastColumn; column += 1) {
      const cell = excelRow.getCell(column);
      if ([STATEMENT_ROW.TOTAL, STATEMENT_ROW.RESULT].includes(row.type)) cell.fill = fill(colors.group);
      if (grand) cell.fill = fill(colors.brand);
      cell.font = { bold: emphasis || grand, ...(grand ? { color: { argb: colors.white } } : {}) };
      if (row.type === STATEMENT_ROW.TOTAL || row.type === STATEMENT_ROW.RESULT)
        cell.border = { top: { style: 'thin', color: { argb: colors.header } } };
    }
  });

  sheet.addRow([]);
  const note = sheet.addRow([layout.footnote]);
  sheet.mergeCells(note.number, 1, note.number, lastColumn);
  note.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF5B6473' } };
  return workbook.xlsx.writeBuffer();
};

/** @returns {Promise<string>} */
const toCsv = (report, options) => {
  const layout = layoutOf(report, options);
  const rows = [
    ...layout.heading.map((line) => [safeCsvCell(line)]),
    [],
    layout.columns.map(safeCsvCell),
    ...layout.rows.map((row) => {
      const amounts = row.type === STATEMENT_ROW.SECTION ? [] : [row.amount, row.compare, row.change];
      const cells = layout.compare ? amounts : amounts.slice(0, 1);
      return [
        row.type === STATEMENT_ROW.ACCOUNT ? safeCsvCell(row.code) : '',
        safeCsvCell(row.label),
        ...cells.map((value) => (value === null || value === undefined ? '' : roundMoney(value, layout.precision))),
        ...(layout.compare && row.type !== STATEMENT_ROW.SECTION
          ? [row.percent === null ? '' : Math.round(row.percent * 1000) / 10]
          : []),
      ];
    }),
  ];
  return new Promise((resolve, reject) => {
    stringify(rows, { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(String.fromCharCode(0xfeff) + output)
    );
  });
};

module.exports = { layoutOf, display, displayPercent, toHtml, toPdf, toXlsx, toCsv, fileName };
