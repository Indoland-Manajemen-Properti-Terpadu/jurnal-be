const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatMoney, formatSheetMoney } = require('../../utils/money');
const { ROW, labelsOf } = require('./profitLoss.calc');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const numberOf = (row) => (row.account ? row.account.accountNumber : '');
const day = (d) => moment(d).format('DD/MM/YYYY');
// nesting of a row in the head account hierarchy; an account row sits one step inside its head
const indentOf = (row) => (row.depth || 0) + (row.type === ROW.ACCOUNT ? 1 : 0);
const sheetLabel = (row) => `${'  '.repeat(indentOf(row))}${row.label ?? ''}`;

/** Heading lines of the sheet: title, company, period, currency. */
const headerLines = (report, companyName) => {
  const text = labelsOf(report.lang).report;
  return [
    text.title,
    companyName || '',
    `${text.period} ${day(report.startDate)} ${text.until} ${day(report.endDate)}`,
    text.currency,
  ];
};

const fileName = (report, ext) =>
  `profit-loss-${moment(report.startDate).format('YYYYMMDD')}-${moment(report.endDate).format('YYYYMMDD')}.${ext}`;

const toHtml = (report, companyName) => {
  const [title, company, period, currency] = headerLines(report, companyName);
  const text = labelsOf(report.lang).report;
  const body = report.rows
    .map((row) => {
      if (row.type === ROW.BLANK) return '<tr class="blank"><td colspan="4">&nbsp;</td></tr>';
      const cell = (n) => (n === null ? '' : formatMoney(n, report.precision));
      return `<tr class="${row.type}"><td>${escapeHtml(numberOf(row))}</td><td style="padding-left: ${
        8 + indentOf(row) * 12
      }px">${escapeHtml(row.label)}</td><td class="right">${cell(row.debit)}</td><td class="right">${cell(
        row.credit
      )}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 11px; color: #222; margin: 20px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 12px; } .head b { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 6px 8px; text-align: left; }
  td { padding: 3px 8px; border-bottom: 1px solid #eee; }
  .right { text-align: right; } .center { text-align: center; }
  tr.head td, tr.title td { font-weight: bold; background: #f0f4fc; }
  tr.subtotal td, tr.total td { font-weight: bold; }
  tr.profit td { font-weight: bold; background: #e3eaf8; }
  tr.blank td { border: none; }
</style></head><body>
<div class="head"><b>${escapeHtml(title)}</b><br>${escapeHtml(company)}<br>${escapeHtml(period)}<br>${escapeHtml(
    currency
  )}</div>
<table><thead><tr><th rowspan="2">${escapeHtml(text.number)}</th><th rowspan="2">${escapeHtml(
    text.name
  )}</th><th colspan="2" class="center">RUPIAH</th></tr><tr><th class="right">${escapeHtml(
    text.debit
  )}</th><th class="right">${escapeHtml(text.credit)}</th></tr></thead><tbody>${body}</tbody></table>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) => htmlToPdf(toHtml(report, companyName), { format: 'A4', margin: '10mm' });

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const text = labelsOf(report.lang).report;
  const sheet = [
    ...headerLines(report, companyName).map((line) => [line]),
    [],
    ['', '', 'RUPIAH', ''],
    [text.number, text.name, text.debit, text.credit],
    ...report.rows.map((row) => [
      numberOf(row),
      sheetLabel(row),
      row.debit === null ? '' : row.debit,
      row.credit === null ? '' : row.credit,
    ]),
  ];
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision);
  ws['!cols'] = [{ wch: 16 }, { wch: 55 }, { wch: 20 }, { wch: 20 }];
  ws['!merges'] = [
    {
      s: { r: headerLines(report, companyName).length + 1, c: 2 },
      e: { r: headerLines(report, companyName).length + 1, c: 3 },
    },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PROFIT LOSS');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report) =>
  new Promise((resolve, reject) => {
    const text = labelsOf(report.lang).report;
    const rows = [
      [text.number, text.name, text.debit, text.credit],
      ...report.rows
        .filter((r) => r.type !== ROW.BLANK)
        .map((r) => [numberOf(r), r.label, r.debit === null ? '' : r.debit, r.credit === null ? '' : r.credit]),
    ];
    stringify(rows, { delimiter: ',' }, (err, output) => (err ? reject(err) : resolve(output)));
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName };
