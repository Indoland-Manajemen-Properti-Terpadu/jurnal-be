/**
 * Exports of the trial balance (§5.6 of the PRO-135 specification): the file follows the screen — mode Rinci / Ringkas
 * and "Sembunyikan saldo nol" are applied (the latter when the report is loaded), the search box is not. Amounts are
 * shown without "Rp", thousands separated by a dot, zero as "–". File name `neraca-saldo-<dari>_<sampai>.<ext>`.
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
const { excelSignedMoneyFormat, roundMoney } = require('../../utils/money');
const { longDay } = require('../profitLoss/profitLoss.calc');
const { display } = require('../profitLoss/profitLoss.export');
const { withReportTags } = require('../../utils/reportTagText');

const TITLE = 'Neraca Saldo';
const GROUPS = ['Saldo awal', 'Mutasi', 'Saldo akhir'];
const AMOUNTS = ['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'];
const CSV_COLUMNS = [
  'Kode',
  'Akun',
  'Saldo awal - Debit',
  'Saldo awal - Kredit',
  'Mutasi - Debit',
  'Mutasi - Kredit',
  'Saldo akhir - Debit',
  'Saldo akhir - Kredit',
];
const ROW = { CATEGORY: 'category', ACCOUNT: 'account', TOTAL: 'total', GRAND: 'grand' };

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Footnote of §5.6 */
const footnoteOf = ({ statement }) =>
  `Dihitung dari ${statement.journal_count} jurnal antara ${longDay(statement.from)} dan ${longDay(
    statement.to
  )}. Saldo awal dari jurnal sebelum ${longDay(statement.from)}; akun laba rugi mulai 1 Januari. Diekspor ${longDay(
    new Date()
  )}.`;

/**
 * Rows below the column heads. Rinci: category title, its accounts, "Total <kategori>"; Ringkas: one row per category;
 * the last row is the total of every account. `amounts` are the six numbers, null on a category title.
 */
const rowsOf = ({ statement }, mode) => {
  const amountsOf = (source) => AMOUNTS.map((field) => source[field]);
  const rows = [];
  statement.groups.forEach((group) => {
    if (mode === 'ringkas') {
      rows.push({
        type: ROW.TOTAL,
        code: '',
        label: group.label,
        note: `${group.rows.length} akun`,
        amounts: amountsOf(group),
      });
      return;
    }
    rows.push({ type: ROW.CATEGORY, code: '', label: group.label, amounts: null });
    group.rows.forEach((row) =>
      rows.push({ type: ROW.ACCOUNT, code: row.code, label: row.name, lines: row.lines, amounts: amountsOf(row) })
    );
    rows.push({ type: ROW.TOTAL, code: '', label: `Total ${group.label}`, amounts: amountsOf(group) });
  });
  rows.push({ type: ROW.GRAND, code: '', label: 'Total', amounts: amountsOf(statement.totals) });
  return rows;
};

const layoutOf = (report, { mode = 'rinci' } = {}) => ({
  precision: report.precision,
  negativeFormat: report.negativeFormat,
  rows: rowsOf(report, mode),
  heading: [
    report.companyName || '',
    TITLE,
    withReportTags(`${longDay(report.statement.from)} s.d. ${longDay(report.statement.to)}`, report),
  ],
  footnote: footnoteOf(report),
});

const fileName = (report, ext) => `neraca-saldo-${report.statement.from}_${report.statement.to}.${ext}`;

const toHtml = (report, options) => {
  const layout = layoutOf(report, options);
  const [company, title, period] = layout.heading;
  const body = layout.rows
    .map((row) => {
      if (row.type === ROW.CATEGORY) return `<tr class="category"><td colspan="8">${escapeHtml(row.label)}</td></tr>`;
      const label = row.note
        ? `${escapeHtml(row.label)} <span class="note">${escapeHtml(row.note)}</span>`
        : escapeHtml(row.label);
      const cells = row.amounts
        .map(
          (value, index) =>
            `<td class="right${index % 2 === 0 ? ' pair' : ''}">${escapeHtml(
              display(value, layout.precision, layout.negativeFormat)
            )}</td>`
        )
        .join('');
      return `<tr class="${row.type}"><td>${escapeHtml(row.code)}</td><td>${label}</td>${cells}</tr>`;
    })
    .join('');
  const groups = GROUPS.map((name) => `<th colspan="2" class="center pair">${name}</th>`).join('');
  const sides = GROUPS.map(() => '<th class="right pair">Debit</th><th class="right">Kredit</th>').join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 7px; color: #222; margin: 0; }
  ${REPORT_PDF_HEADER_STYLES}
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }
  thead th { background: ${PDF_COLOR}; color: #fff; padding: 4px 6px; text-align: left; }
  thead th.center { text-align: center; border-bottom: 1px solid rgba(255,255,255,.4); }
  th.right { text-align: right; }
  td { padding: 3px 4px; border-bottom: 1px solid #eee; white-space: normal; overflow-wrap: anywhere; }
  .pair { border-left: 1px solid #c9d3e8; }
  .right { text-align: right; } .note { color: #777; font-size: 8px; }
  tr.category td { font-weight: bold; background: #eef2fa; }
  tr.total td { font-weight: bold; background: #f5f7fc; }
  tr.grand td { font-weight: bold; background: ${PDF_COLOR}; color: #fff; }
  .foot { margin-top: 10px; font-size: 8px; color: #555; }
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(company, title, period)}
<div class="content">
<table><colgroup><col style="width:10%"><col style="width:25%"><col style="width:10.8%"><col style="width:10.8%"><col style="width:10.8%"><col style="width:10.8%"><col style="width:10.8%"><col style="width:11%"></colgroup><thead><tr><th rowspan="2">Kode</th><th rowspan="2">Akun</th>${groups}</tr><tr>${sides}</tr></thead><tbody>${body}</tbody></table>
<p class="foot">${escapeHtml(layout.footnote)}</p>
</div>
</body></html>`;
};

/** @returns {Promise<Buffer>} A4 landscape with the table head repeated on every page. */
const toPdf = (report, options) =>
  htmlToPdf(toHtml(report, options), {
    ...reportPdfOptions(report.companyName, TITLE, layoutOf(report, options).heading[2]),
    landscape: true,
    continuationHeader: null,
  });

/** @returns {Promise<Buffer>} */
const toXlsx = async (report, options) => {
  const layout = layoutOf(report, options);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(TITLE, { views: [{ showGridLines: false, state: 'frozen', ySplit: 6 }] });
  sheet.columns = [{ width: 12 }, { width: 38 }, ...AMOUNTS.map(() => ({ width: 16 }))];
  const colors = { brand: 'FF14327A', header: 'FF244496', section: 'FFDBE5F8', group: 'FFF1F5FD', white: 'FFFFFFFF' };
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const band = (value, font, color, height) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, 8);
    row.height = height;
    row.getCell(1).font = font;
    for (let column = 1; column <= 8; column += 1) row.getCell(column).fill = fill(color);
  };
  band(layout.heading[0], { bold: true, size: 18, color: { argb: colors.white } }, colors.brand, 30);
  band(layout.heading[1], { size: 13, color: { argb: colors.white } }, colors.brand, 22);
  band(layout.heading[2], { italic: true, color: { argb: colors.brand } }, colors.section, 20);
  sheet.addRow([]);
  const groupHeader = sheet.addRow(['', '', GROUPS[0], '', GROUPS[1], '', GROUPS[2], '']);
  const sideHeader = sheet.addRow(['Kode', 'Akun', ...GROUPS.flatMap(() => ['Debit', 'Kredit'])]);
  sheet.mergeCells(groupHeader.number, 1, sideHeader.number, 1);
  sheet.mergeCells(groupHeader.number, 2, sideHeader.number, 2);
  GROUPS.forEach((_, index) => sheet.mergeCells(groupHeader.number, 3 + index * 2, groupHeader.number, 4 + index * 2));
  [groupHeader, sideHeader].forEach((row) => {
    Object.assign(row, { height: 20 });
    row.eachCell((cell, column) => {
      Object.assign(cell, {
        fill: fill(colors.header),
        font: { bold: true, color: { argb: colors.white } },
        alignment: { horizontal: column > 2 ? 'right' : 'left', vertical: 'middle' },
      });
    });
  });

  const money = excelSignedMoneyFormat(layout.precision, layout.negativeFormat);
  layout.rows.forEach((row) => {
    if (row.type === ROW.CATEGORY) {
      const category = sheet.addRow([safeCsvCell(row.label)]);
      sheet.mergeCells(category.number, 1, category.number, 8);
      for (let column = 1; column <= 8; column += 1) {
        category.getCell(column).fill = fill(colors.section);
        category.getCell(column).font = { bold: true, color: { argb: colors.brand } };
      }
      return;
    }
    const label = row.note ? `${row.label} (${row.note})` : row.label;
    const amounts = row.amounts ? row.amounts.map((value) => roundMoney(value, layout.precision)) : AMOUNTS.map(() => '');
    const excelRow = sheet.addRow([safeCsvCell(row.code), safeCsvCell(label), ...amounts]);
    if (row.type === ROW.ACCOUNT) excelRow.getCell(2).alignment = { indent: 1 };
    amounts.forEach((value, index) => {
      if (typeof value !== 'number') return;
      const cell = excelRow.getCell(index + 3);
      cell.numFmt = money;
      cell.alignment = { horizontal: 'right' };
    });
    const grand = row.type === ROW.GRAND;
    const total = row.type === ROW.TOTAL || grand;
    for (let column = 1; column <= 8; column += 1) {
      const cell = excelRow.getCell(column);
      if (row.type === ROW.TOTAL) cell.fill = fill(colors.group);
      if (grand) cell.fill = fill(colors.brand);
      if (total) cell.font = { bold: true, ...(grand ? { color: { argb: colors.white } } : {}) };
      if (row.type === ROW.TOTAL) cell.border = { top: { style: 'thin', color: { argb: colors.header } } };
    }
  });

  sheet.addRow([]);
  const note = sheet.addRow([layout.footnote]);
  sheet.mergeCells(note.number, 1, note.number, 8);
  note.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF5B6473' } };
  return workbook.xlsx.writeBuffer();
};

/** @returns {Promise<string>} */
const toCsv = (report, options) => {
  const layout = layoutOf(report, options);
  const rows = [
    ...layout.heading.map((line) => [safeCsvCell(line)]),
    [],
    CSV_COLUMNS.map(safeCsvCell),
    ...layout.rows.map((row) =>
      row.type === ROW.CATEGORY
        ? ['', safeCsvCell(row.label), ...AMOUNTS.map(() => '')]
        : [
            safeCsvCell(row.code),
            safeCsvCell(row.note ? `${row.label} (${row.note})` : row.label),
            ...(row.amounts ? row.amounts.map((value) => roundMoney(value, layout.precision)) : AMOUNTS.map(() => '')),
          ]
    ),
  ];
  return new Promise((resolve, reject) => {
    stringify(rows, { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(String.fromCharCode(0xfeff) + output)
    );
  });
};

module.exports = { layoutOf, toHtml, toPdf, toXlsx, toCsv, fileName };
