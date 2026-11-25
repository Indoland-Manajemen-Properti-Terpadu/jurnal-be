const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatSignedMoney, formatSheetMoney } = require('../../utils/money');
const { COLUMN, COLUMNS } = require('./trialBalance.calc');

// column groups of the sheet, in order
const GROUP_TITLE = {
  [COLUMN.OPENING]: 'SALDO AWAL',
  [COLUMN.MOVEMENT]: 'JURNAL PENYESUAIAN',
  [COLUMN.CLOSING]: 'SALDO AKHIR SETELAH PENYESUAIAN',
  [COLUMN.PROFIT_LOSS]: 'LABA RUGI',
  [COLUMN.BALANCE_SHEET]: 'NERACA',
};

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const day = (d) => moment(d).format('DD/MM/YYYY');

const headerLines = (report, companyName) => [
  'TRIAL BALANCE',
  companyName || '',
  `PERIODE ${day(report.startDate)} S/D ${day(report.endDate)}`,
  '(dalam Rupiah)',
];

const fileName = (report, ext) =>
  `trial-balance-${moment(report.startDate).format('YYYYMMDD')}-${moment(report.endDate).format('YYYYMMDD')}.${ext}`;

/** The ten debit/credit cells of a row (null = not applicable = empty cell). */
const cells = (byColumn) =>
  COLUMNS.flatMap((column) => {
    const cell = byColumn[column];
    return cell ? [cell.debit, cell.credit] : [null, null];
  });

/**
 * Rows of the sheet below the headings: the accounts, the totals and the balancing row.
 * @returns {Array<{kind: string, number: string, name: string, cells: Array<number|null>}>}
 */
const sheetRows = (report) => [
  ...report.accounts.map((entry) => ({
    kind: entry.account.isHead ? 'head' : 'account',
    number: entry.account.accountNumber,
    name: entry.account.name,
    cells: cells(entry),
  })),
  // as in the sheet: the two rows below the accounts have no label
  { kind: 'total', number: '', name: '', cells: cells(report.totals) },
  { kind: 'balancing', number: '', name: '', cells: cells(report.balancing) },
];

const toHtml = (report, companyName) => {
  const [title, company, period, currency] = headerLines(report, companyName);
  const cell = (n) =>
    `<td class="right">${n === null ? '' : formatSignedMoney(n, report.precision, report.negativeFormat)}</td>`;
  const body = sheetRows(report)
    .map(
      (row) =>
        `<tr class="${row.kind}"><td>${escapeHtml(row.number)}</td><td>${escapeHtml(row.name)}</td>${row.cells
          .map(cell)
          .join('')}</tr>`
    )
    .join('');
  const groups = COLUMNS.map((column) => `<th colspan="2" class="center">${GROUP_TITLE[column]}</th>`).join('');
  const debitCredit = COLUMNS.map(() => '<th class="right">DEBIT</th><th class="right">CREDIT</th>').join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 8px; color: #222; margin: 12px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 10px; } .head b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 4px 4px; text-align: left; }
  td { padding: 2px 4px; border-bottom: 1px solid #eee; white-space: nowrap; }
  .right { text-align: right; } .center { text-align: center; }
  tr.head td { font-weight: bold; background: #f0f4fc; }
  tr.total td { font-weight: bold; background: #e3eaf8; }
  tr.balancing td { font-weight: bold; }
</style></head><body>
<div class="head"><b>${escapeHtml(title)}</b><br>${escapeHtml(company)}<br>${escapeHtml(period)}<br>${escapeHtml(
    currency
  )}</div>
<table><thead><tr><th rowspan="2">Account Number</th><th rowspan="2">Account Name</th>${groups}</tr><tr>${debitCredit}</tr></thead><tbody>${body}</tbody></table>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), { format: 'A4', landscape: true, margin: '8mm' });

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const heading = headerLines(report, companyName);
  const groupRow = ['', '', ...COLUMNS.flatMap((column) => [GROUP_TITLE[column], ''])];
  const sheet = [
    ...heading.map((line) => [line]),
    [],
    ['Account Number', 'Account Name', ...groupRow.slice(2)],
    ['', '', ...COLUMNS.flatMap(() => ['DEBIT', 'CREDIT'])],
    [],
    ...sheetRows(report).map((row) => [row.number, row.name, ...row.cells.map((n) => (n === null ? '' : n))]),
  ];
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision, report.negativeFormat);
  const groupRowIndex = heading.length + 1;
  ws['!merges'] = [
    ...COLUMNS.map((_, i) => ({ s: { r: groupRowIndex, c: 2 + i * 2 }, e: { r: groupRowIndex, c: 3 + i * 2 } })),
  ];
  ws['!cols'] = [{ wch: 16 }, { wch: 45 }, ...COLUMNS.flatMap(() => [{ wch: 16 }, { wch: 16 }])];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'TRIAL BALANCE');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report) =>
  new Promise((resolve, reject) => {
    const rows = [
      [
        'Account Number',
        'Account Name',
        ...COLUMNS.flatMap((column) => [`${GROUP_TITLE[column]} DEBIT`, `${GROUP_TITLE[column]} CREDIT`]),
      ],
      ...sheetRows(report).map((row) => [row.number, row.name, ...row.cells.map((n) => (n === null ? '' : n))]),
    ];
    stringify(rows, { delimiter: ',' }, (err, output) => (err ? reject(err) : resolve(output)));
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName };
