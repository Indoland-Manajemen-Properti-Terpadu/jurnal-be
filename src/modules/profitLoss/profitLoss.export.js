/**
 * Exports of the income statement (§5.6 of the specification): the file follows the screen — mode Rinci / Ringkas and
 * "Sembunyikan saldo nol" are applied, the search box is not. Amounts are shown without "Rp", thousands separated by a
 * dot, an amount opposite to the normal balance in parentheses, zero as "–".
 */
const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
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
  body { font-family: Arial, sans-serif; font-size: 10px; color: #222; margin: 0; }
  .kop { background: ${PDF_COLOR}; color: #fff; padding: 12px 14px; margin-bottom: 12px; }
  .kop b { font-size: 15px; display: block; } .kop .company { font-size: 12px; } .kop .period { font-size: 10px; }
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
<div class="kop"><span class="company">${escapeHtml(company)}</span><b>${escapeHtml(
    title
  )}</b><span class="period">${escapeHtml(period)}</span></div>
<table><thead><tr>${layout.columns
    .map((column, index) => `<th class="${index > 1 ? 'right' : ''}">${escapeHtml(column)}</th>`)
    .join('')}</tr></thead><tbody>${body}</tbody></table>
<p class="note">${escapeHtml(layout.footnote)}</p>
</body></html>`;
};

/** @returns {Promise<Buffer>} A4 portrait, the table header repeated on every page, "Halaman x dari y" in the footer */
const toPdf = (report, options) =>
  htmlToPdf(toHtml(report, options), {
    format: 'A4',
    margin: { top: '10mm', right: '10mm', bottom: '14mm', left: '10mm' },
    footerTemplate:
      '<div style="width:100%;font-family:Arial,sans-serif;font-size:8px;color:#555;text-align:center;padding:0 10mm">' +
      'Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></div>',
  });

/** @returns {Buffer} */
const toXlsx = (report, options) => {
  const layout = layoutOf(report, options);
  const sheet = [
    ...layout.heading.map((line) => [line]),
    [],
    layout.columns,
    ...layout.rows.map((row) => {
      const amounts = row.type === STATEMENT_ROW.SECTION ? [] : [row.amount, row.compare, row.change];
      const cells = layout.compare ? amounts : amounts.slice(0, 1);
      return [
        row.type === STATEMENT_ROW.ACCOUNT ? row.code : '',
        row.label,
        ...cells.map((value) => (value === null || value === undefined ? '' : roundMoney(value, layout.precision))),
        ...(layout.compare && row.type !== STATEMENT_ROW.SECTION
          ? [row.percent === null ? '' : Math.round(row.percent * 1000) / 10]
          : []),
      ];
    }),
    [],
    [layout.footnote],
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheet);
  // numbers as numbers: negative in red (parentheses or minus, as the site wants), zero as "-" (§5.6)
  const money = excelSignedMoneyFormat(layout.precision, layout.negativeFormat);
  const minus = normalizeNegativeFormat(layout.negativeFormat) === NEGATIVE_FORMAT.MINUS;
  const percentFormat = minus ? '0.0"%";[Red]-0.0"%";"-"' : '0.0"%";[Red](0.0"%");"-"';
  Object.keys(ws)
    .filter((ref) => ref[0] !== '!' && ws[ref].t === 'n')
    .forEach((ref) => {
      // eslint-disable-next-line no-param-reassign
      ws[ref].z = ref.startsWith('F') ? percentFormat : money;
    });
  const headingRows = layout.heading.length;
  ws['!cols'] = [{ wch: 14 }, { wch: 48 }, ...layout.columns.slice(2).map(() => ({ wch: 18 }))];
  ws['!merges'] = layout.heading.map((_, index) => ({
    s: { r: index, c: 0 },
    e: { r: index, c: layout.columns.length - 1 },
  }));
  // the column header stays visible while scrolling
  ws['!freeze'] = { xSplit: 0, ySplit: headingRows + 2 };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laba Rugi');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report, options) => {
  const layout = layoutOf(report, options);
  const rows = [
    ...layout.heading.map((line) => [line]),
    layout.columns,
    ...layout.rows.map((row) => {
      const amounts = row.type === STATEMENT_ROW.SECTION ? [] : [row.amount, row.compare, row.change];
      const cells = layout.compare ? amounts : amounts.slice(0, 1);
      return [
        row.type === STATEMENT_ROW.ACCOUNT ? row.code : '',
        row.label,
        ...cells.map((value) =>
          value === null || value === undefined ? '' : roundMoney(value, layout.precision).toFixed(layout.precision)
        ),
        ...(layout.compare && row.type !== STATEMENT_ROW.SECTION
          ? [row.percent === null ? '' : (row.percent * 100).toFixed(1)]
          : []),
      ];
    }),
    [layout.footnote],
  ];
  return new Promise((resolve, reject) => {
    stringify(rows, { delimiter: ',' }, (err, output) => (err ? reject(err) : resolve(output)));
  });
};

module.exports = { layoutOf, display, displayPercent, toHtml, toPdf, toXlsx, toCsv, fileName };
