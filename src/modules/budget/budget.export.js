/**
 * Exports (PDF, Excel, CSV) of the budget vs actual income statement and of the budget management report. Pure builders apart from the PDF render, so
 * they can be unit tested.
 */
const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { ROW } = require('../profitLoss/profitLoss.calc');

const TEXT = {
  id: {
    title: 'LAPORAN LABA RUGI ANGGARAN',
    budget: 'Anggaran',
    period: 'PERIODE',
    until: 'S/D',
    currency: '(dalam Rupiah)',
    number: 'Nomor Akun',
    name: 'Nama Akun',
    planned: 'Anggaran',
    actual: 'Realisasi',
    variance: 'Selisih',
    percent: '% Realisasi',
  },
  en: {
    title: 'BUDGET VS ACTUAL INCOME STATEMENT',
    budget: 'Budget',
    period: 'PERIOD',
    until: 'TO',
    currency: '(in Rupiah)',
    number: 'Account Number',
    name: 'Account Name',
    planned: 'Budget',
    actual: 'Actual',
    variance: 'Variance',
    percent: '% of Budget',
  },
};
// the profit & loss sheet mixes languages; its budget version uses Indonesian
const textOf = (lang) => TEXT[lang] || TEXT.id;

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const money = (n) => Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentText = (n) => (n === null || n === undefined ? '-' : `${money(n)}%`);
const numberOf = (row) => (row.account ? row.account.accountNumber : '');
const day = (d) => moment(d).format('DD/MM/YYYY');
const blank = (n) => (n === null || n === undefined ? '' : n);
const monthLabel = (month) => moment(month, 'YYYY-MM').format('MMM YYYY');

/** Heading lines: title, company, budget, period, currency. */
const headerLines = (report, companyName) => {
  const text = textOf(report.lang);
  return [
    text.title,
    companyName || '',
    `${text.budget}: ${report.budget.name} (${monthLabel(report.budget.startMonth)} - ${monthLabel(
      report.budget.endMonth
    )})`,
    `${text.period} ${day(report.startDate)} ${text.until} ${day(report.endDate)}`,
    text.currency,
  ];
};

const columns = (report) => {
  const text = textOf(report.lang);
  return [text.number, text.name, text.planned, text.actual, text.variance, text.percent];
};

const fileName = (report, ext) =>
  `budget-income-statement-${moment(report.startDate).format('YYYYMMDD')}-${moment(report.endDate).format(
    'YYYYMMDD'
  )}.${ext}`;

/** Data rows of the sheets (Excel, CSV): amounts as numbers, the percentage as a number without `%`. */
const dataRows = (report) =>
  report.rows
    .filter((row) => row.type !== ROW.BLANK)
    .map((row) => [numberOf(row), row.label, blank(row.budget), blank(row.actual), blank(row.variance), blank(row.percent)]);

const toHtml = (report, companyName) => {
  const lines = headerLines(report, companyName);
  const body = report.rows
    .map((row) => {
      if (row.type === ROW.BLANK) return '<tr class="blank"><td colspan="6">&nbsp;</td></tr>';
      const cell = (n) => (n === null ? '' : money(n));
      const flag = row.favorable === false ? ' bad' : '';
      return `<tr class="${row.type}"><td>${escapeHtml(numberOf(row))}</td><td>${escapeHtml(
        row.label
      )}</td><td class="right">${cell(row.budget)}</td><td class="right">${cell(
        row.actual
      )}</td><td class="right${flag}">${cell(row.variance)}</td><td class="right">${
        row.budget === null ? '' : percentText(row.percent)
      }</td></tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 10px; color: #222; margin: 20px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 12px; } .head b { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 6px 8px; text-align: left; }
  td { padding: 3px 8px; border-bottom: 1px solid #eee; }
  .right { text-align: right; } .bad { color: #c62828; }
  tr.head td, tr.title td { font-weight: bold; background: #f0f4fc; }
  tr.account td:nth-child(2) { padding-left: 20px; }
  tr.subtotal td, tr.total td { font-weight: bold; }
  tr.profit td { font-weight: bold; background: #e3eaf8; }
  tr.blank td { border: none; }
</style></head><body>
<div class="head"><b>${escapeHtml(lines[0])}</b><br>${lines.slice(1).map(escapeHtml).join('<br>')}</div>
<table><thead><tr>${columns(report)
    .map((title, i) => `<th${i > 1 ? ' class="right"' : ''}>${escapeHtml(title)}</th>`)
    .join('')}</tr></thead><tbody>${body}</tbody></table>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), { format: 'A4', landscape: true, margin: '10mm' });

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const sheet = [...headerLines(report, companyName).map((line) => [line]), [], columns(report), ...dataRows(report)];
  const ws = XLSX.utils.aoa_to_sheet(sheet);
  ws['!cols'] = [{ wch: 16 }, { wch: 50 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BUDGET VS ACTUAL');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report) =>
  new Promise((resolve, reject) => {
    stringify([columns(report), ...dataRows(report)], { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(output)
    );
  });

// ---------------------------------------------------------------- budget management (budget per month)

const MANAGEMENT_TEXT = {
  id: { title: 'ANGGARAN', total: 'Total', number: 'Nomor Akun', name: 'Nama Akun', currency: '(dalam Rupiah)' },
  en: { title: 'BUDGET', total: 'Total', number: 'Account Number', name: 'Account Name', currency: '(in Rupiah)' },
};
const managementTextOf = (lang) => MANAGEMENT_TEXT[lang] || MANAGEMENT_TEXT.id;

/** Heading lines: company, budget name, its months, currency (as in the budget report of Mekari Jurnal). */
const managementHeaderLines = (report, companyName) => {
  const text = managementTextOf(report.lang);
  const first = report.months[0];
  const last = report.months[report.months.length - 1];
  return [
    `${text.title} ${report.budget.name}`,
    companyName || '',
    `${moment(first, 'YYYY-MM').format('MMMM YYYY')} - ${moment(last, 'YYYY-MM').format('MMMM YYYY')}`,
    text.currency,
  ];
};

const managementColumns = (report) => {
  const text = managementTextOf(report.lang);
  return [text.number, text.name, ...report.months.map(monthLabel), text.total];
};

const managementFileName = (report, ext) => `budget-${report.months[0]}-${report.months[report.months.length - 1]}.${ext}`;

/** Data rows of the sheets: one amount per month and the total, empty on head, title and blank rows. */
const managementDataRows = (report) =>
  report.rows
    .filter((row) => row.type !== ROW.BLANK)
    .map((row) => [
      numberOf(row),
      row.label,
      ...(row.amounts === null ? report.months.map(() => '') : row.amounts),
      blank(row.total),
    ]);

const managementToHtml = (report, companyName) => {
  const lines = managementHeaderLines(report, companyName);
  const span = report.months.length + 3;
  // a negative amount is shown in brackets, as in an income statement
  const cell = (n) => (n < 0 ? `(${money(-n)})` : money(n));
  const body = report.rows
    .map((row) => {
      if (row.type === ROW.BLANK) return `<tr class="blank"><td colspan="${span}">&nbsp;</td></tr>`;
      const amounts = row.amounts === null ? report.months.map(() => '') : row.amounts.map(cell);
      return `<tr class="${row.type}"><td>${escapeHtml(numberOf(row))}</td><td>${escapeHtml(row.label)}</td>${[
        ...amounts,
        row.total === null ? '' : cell(row.total),
      ]
        .map((value) => `<td class="right">${value}</td>`)
        .join('')}</tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 10px; color: #222; margin: 20px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 12px; } .head b { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 6px 8px; text-align: left; }
  td { padding: 3px 8px; border-bottom: 1px solid #eee; }
  .right { text-align: right; }
  tr.head td, tr.title td { font-weight: bold; background: #f0f4fc; }
  tr.account td:nth-child(2) { padding-left: 20px; }
  tr.subtotal td, tr.total td { font-weight: bold; }
  tr.profit td { font-weight: bold; background: #e3eaf8; }
  tr.blank td { border: none; }
</style></head><body>
<div class="head"><b>${escapeHtml(lines[0])}</b><br>${lines.slice(1).map(escapeHtml).join('<br>')}</div>
<table><thead><tr>${managementColumns(report)
    .map((title, i) => `<th${i > 1 ? ' class="right"' : ''}>${escapeHtml(title)}</th>`)
    .join('')}</tr></thead><tbody>${body}</tbody></table>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const managementToPdf = (report, companyName) =>
  htmlToPdf(managementToHtml(report, companyName), { format: 'A4', landscape: true, margin: '10mm' });

/** @returns {Buffer} */
const managementToXlsx = (report, companyName) => {
  const sheet = [
    ...managementHeaderLines(report, companyName).map((line) => [line]),
    [],
    managementColumns(report),
    ...managementDataRows(report),
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheet);
  ws['!cols'] = [{ wch: 16 }, { wch: 45 }, ...report.months.map(() => ({ wch: 16 })), { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BUDGET');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const managementToCsv = (report) =>
  new Promise((resolve, reject) => {
    stringify([managementColumns(report), ...managementDataRows(report)], { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(output)
    );
  });

module.exports = {
  toHtml,
  toPdf,
  toXlsx,
  toCsv,
  fileName,
  dataRows,
  headerLines,
  managementToHtml,
  managementToPdf,
  managementToXlsx,
  managementToCsv,
  managementFileName,
  managementDataRows,
};
