const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { formatSignedMoney, formatSheetMoney } = require('../../utils/money');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const day = (d) => moment(d).format('DD/MM/YYYY');

const headerLines = (report, companyName) => [
  'LAPORAN PERUBAHAN MODAL',
  companyName || '',
  `PERIODE ${day(report.startDate)} S/D ${day(report.endDate)}`,
  '(dalam Rupiah)',
];

const fileName = (report, ext) =>
  `perubahan-modal-${moment(report.startDate).format('YYYYMMDD')}-${moment(report.endDate).format('YYYYMMDD')}.${ext}`;

/**
 * Rows of the sheet below the headings (amount null = empty cell).
 * @returns {Array<{kind: string, number: string, name: string, amount: number|null}>}
 */
const sheetRows = (report) => {
  const accountRow = ({ account, amount }) => ({
    kind: account.isHead ? 'head' : 'account',
    number: account.accountNumber,
    name: account.name,
    amount,
  });
  const rows = [
    { kind: 'section', number: '', name: 'Ekuitas Awal Periode', amount: null },
    ...report.opening.accounts.map(accountRow),
  ];
  if (report.opening.priorProfit !== 0) {
    rows.push({ kind: 'account', number: '', name: 'Laba Periode Sebelumnya', amount: report.opening.priorProfit });
  }
  rows.push({ kind: 'subtotal', number: '', name: 'Total Ekuitas Awal Periode', amount: report.opening.total });
  rows.push({ kind: 'subtotal', number: '', name: 'Laba Tahun Berjalan', amount: report.profit });
  if (report.movements.accounts.length > 0) {
    rows.push({ kind: 'section', number: '', name: 'Penambahan / (Pengurangan) Modal', amount: null });
    rows.push(...report.movements.accounts.map(accountRow));
    rows.push({
      kind: 'subtotal',
      number: '',
      name: 'Total Penambahan / (Pengurangan) Modal',
      amount: report.movements.total,
    });
  }
  rows.push({ kind: 'total', number: '', name: 'Ekuitas Akhir Periode', amount: report.closing });
  return rows;
};

const toHtml = (report, companyName) => {
  const [title, company, period, currency] = headerLines(report, companyName);
  const body = sheetRows(report)
    .map(
      (row) =>
        `<tr class="${row.kind}"><td>${escapeHtml(row.number)}</td><td>${escapeHtml(row.name)}</td><td class="right">${
          row.amount === null ? '' : formatSignedMoney(row.amount, report.precision, report.negativeFormat)
        }</td></tr>`
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: 10px; color: #222; margin: 16px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 12px; } .head b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 5px 6px; text-align: left; }
  td { padding: 4px 6px; border-bottom: 1px solid #eee; }
  .right { text-align: right; }
  tr.section td, tr.head td { font-weight: bold; background: #f0f4fc; }
  tr.subtotal td { font-weight: bold; }
  tr.total td { font-weight: bold; background: #e3eaf8; }
</style></head><body>
<div class="head"><b>${escapeHtml(title)}</b><br>${escapeHtml(company)}<br>${escapeHtml(period)}<br>${escapeHtml(
    currency
  )}</div>
<table><thead><tr><th>Account Number</th><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${body}</tbody></table>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) => htmlToPdf(toHtml(report, companyName), { format: 'A4', margin: '10mm' });

const tableRows = (report) => sheetRows(report).map((row) => [row.number, row.name, row.amount === null ? '' : row.amount]);

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const sheet = [
    ...headerLines(report, companyName).map((line) => [line]),
    [],
    ['Account Number', 'Keterangan', 'Jumlah'],
    ...tableRows(report),
  ];
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision, report.negativeFormat);
  ws['!cols'] = [{ wch: 16 }, { wch: 45 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Perubahan modal');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report) =>
  new Promise((resolve, reject) => {
    stringify([['Account Number', 'Keterangan', 'Jumlah'], ...tableRows(report)], { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(output)
    );
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName, sheetRows };
