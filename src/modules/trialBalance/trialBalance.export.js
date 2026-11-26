/**
 * Exports of the trial balance (§5.6 of the PRO-135 specification): the file follows the screen — mode Rinci / Ringkas
 * and "Sembunyikan saldo nol" are applied (the latter when the report is loaded), the search box is not. Amounts are
 * shown without "Rp", thousands separated by a dot, zero as "–". File name `neraca-saldo-<dari>_<sampai>.<ext>`.
 */
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { excelSignedMoneyFormat, roundMoney } = require('../../utils/money');
const { longDay } = require('../profitLoss/profitLoss.calc');
const { display } = require('../profitLoss/profitLoss.export');

const TITLE = 'Neraca Saldo';
const GROUPS = ['Saldo awal', 'Mutasi', 'Saldo akhir'];
const AMOUNTS = ['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'];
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
  heading: [report.companyName || '', TITLE, `${longDay(report.statement.from)} s.d. ${longDay(report.statement.to)}`],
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
  body { font-family: Arial, sans-serif; font-size: 9px; color: #222; margin: 0; }
  .kop { background: ${PDF_COLOR}; color: #fff; padding: 12px 14px; margin-bottom: 12px; }
  .kop b { font-size: 15px; display: block; } .kop .company { font-size: 12px; } .kop .period { font-size: 10px; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: ${PDF_COLOR}; color: #fff; padding: 4px 6px; text-align: left; }
  thead th.center { text-align: center; border-bottom: 1px solid rgba(255,255,255,.4); }
  th.right { text-align: right; }
  td { padding: 3px 6px; border-bottom: 1px solid #eee; white-space: nowrap; }
  .pair { border-left: 1px solid #c9d3e8; }
  .right { text-align: right; } .note { color: #777; font-size: 8px; }
  tr.category td { font-weight: bold; background: #eef2fa; }
  tr.total td { font-weight: bold; background: #f5f7fc; }
  tr.grand td { font-weight: bold; background: ${PDF_COLOR}; color: #fff; }
  .foot { margin-top: 10px; font-size: 8px; color: #555; }
</style></head><body>
<div class="kop"><span class="company">${escapeHtml(company)}</span><b>${escapeHtml(
    title
  )}</b><span class="period">${escapeHtml(period)}</span></div>
<table><thead><tr><th rowspan="2">Kode</th><th rowspan="2">Akun</th>${groups}</tr><tr>${sides}</tr></thead><tbody>${body}</tbody></table>
<p class="foot">${escapeHtml(layout.footnote)}</p>
</body></html>`;
};

/** @returns {Promise<Buffer>} A4 landscape (eight columns), the table head repeated on every page, "Halaman x dari y" */
const toPdf = (report, options) =>
  htmlToPdf(toHtml(report, options), {
    format: 'A4',
    landscape: true,
    margin: { top: '10mm', right: '10mm', bottom: '14mm', left: '10mm' },
    footerTemplate:
      '<div style="width:100%;font-family:Arial,sans-serif;font-size:8px;color:#555;text-align:center;padding:0 10mm">' +
      'Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></div>',
  });

const rowCells = (row, precision) => [
  row.code,
  row.note ? `${row.label} (${row.note})` : row.label,
  ...(row.amounts ? row.amounts.map((value) => roundMoney(value, precision)) : AMOUNTS.map(() => '')),
];

/** @returns {Buffer} */
const toXlsx = (report, options) => {
  const layout = layoutOf(report, options);
  const sheet = [
    ...layout.heading.map((line) => [line]),
    [],
    ['Kode', 'Akun', GROUPS[0], '', GROUPS[1], '', GROUPS[2], ''],
    ['', '', ...GROUPS.flatMap(() => ['Debit', 'Kredit'])],
    ...layout.rows.map((row) => rowCells(row, layout.precision)),
    [],
    [layout.footnote],
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheet);
  const money = excelSignedMoneyFormat(layout.precision, layout.negativeFormat);
  Object.keys(ws)
    .filter((ref) => ref[0] !== '!' && ws[ref].t === 'n')
    .forEach((ref) => {
      // eslint-disable-next-line no-param-reassign
      ws[ref].z = money;
    });
  const headRow = layout.heading.length + 1;
  ws['!cols'] = [{ wch: 12 }, { wch: 44 }, ...AMOUNTS.map(() => ({ wch: 17 }))];
  ws['!merges'] = [
    ...layout.heading.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: 7 } })),
    { s: { r: headRow, c: 0 }, e: { r: headRow + 1, c: 0 } },
    { s: { r: headRow, c: 1 }, e: { r: headRow + 1, c: 1 } },
    ...GROUPS.map((_, i) => ({ s: { r: headRow, c: 2 + i * 2 }, e: { r: headRow, c: 3 + i * 2 } })),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, TITLE);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report, options) => {
  const layout = layoutOf(report, options);
  const rows = [
    ...layout.heading.map((line) => [line]),
    ['Kode', 'Akun', ...GROUPS.flatMap((name) => [`${name} debit`, `${name} kredit`])],
    ...layout.rows.map((row) => {
      const cells = rowCells(row, layout.precision);
      return [...cells.slice(0, 2), ...cells.slice(2).map((v) => (v === '' ? v : v.toFixed(layout.precision)))];
    }),
    [layout.footnote],
  ];
  return new Promise((resolve, reject) => {
    stringify(rows, { delimiter: ',' }, (err, output) => (err ? reject(err) : resolve(output)));
  });
};

module.exports = { layoutOf, toHtml, toPdf, toXlsx, toCsv, fileName };
