/** Pure builders for the two PRO-197 detail exports. Amounts are summed before rounding. */
const moment = require('moment');
const { roundMoney, formatMoney } = require('../../utils/money');
const { getSourceLabel } = require('./journal.source');
const { safeCell, escapeHtml } = require('./journal.export');
const { REPORT_PDF_HEADER_STYLES, REPORT_PDF_THEME_STYLES, reportPdfHeaderHtml } = require('../../utils/reportPdfLayout');

const date = (value) => (value ? moment(value).format('DD/MM/YYYY') : '-');
const sum = (rows, key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);

const journalReport = (journal, precision) => {
  const lines = journal.transactionDetail || [];
  const debit = sum(lines, 'debit');
  const credit = sum(lines, 'credit');
  return {
    number: String(journal.referenceNumber || journal.transactionNumber || '-'),
    date: date(journal.transactionDate),
    source: getSourceLabel(journal.sourceType),
    sourceDocument: journal.sourceId ? String(journal.sourceId) : '-',
    type: journal.transactionType || '-',
    notes: journal.notes || '',
    lines: lines.map((line) => ({
      accountNumber: line.account?.accountNumber || '-',
      accountName: line.account?.name || '-',
      description: line.description || '',
      debit: roundMoney(line.debit, precision),
      credit: roundMoney(line.credit, precision),
    })),
    totalDebit: roundMoney(debit, precision),
    totalCredit: roundMoney(credit, precision),
    difference: roundMoney(debit - credit, precision),
    precision,
  };
};

const journalRows = (report) => [
  ['Detail Jurnal', safeCell(report.number)],
  ['Tanggal', report.date],
  ['Dokumen sumber', safeCell(report.sourceDocument)],
  ['Sumber', safeCell(report.source)],
  ['Jenis transaksi', safeCell(report.type)],
  ['Catatan', safeCell(report.notes)],
  [],
  ['Kode akun', 'Nama akun', 'Keterangan', 'Debit', 'Kredit'],
  ...report.lines.map((line) => [
    safeCell(String(line.accountNumber)),
    safeCell(line.accountName),
    safeCell(line.description),
    line.debit,
    line.credit,
  ]),
  ['Total', '', '', report.totalDebit, report.totalCredit],
  ['Selisih', '', '', report.difference],
];

const matches = (row, search) =>
  !search ||
  [row.transactionNumber, row.referenceNumber, row.description, row.notes].some((value) =>
    String(value || '')
      .toLocaleLowerCase('id-ID')
      .includes(search.toLocaleLowerCase('id-ID'))
  );

const accountReport = (entry, { startDate, endDate, search = '', precision }) => {
  const rows = (entry.transactions || []).filter((row) => matches(row, search));
  return {
    account: entry.account,
    startDate,
    endDate,
    search,
    precision,
    openingBalance: roundMoney(entry.openingBalance, precision),
    rows: rows.map((row) => ({
      date: date(row.transactionDate),
      number: row.referenceNumber || row.transactionNumber || '-',
      description: row.description || row.notes || '',
      debit: roundMoney(row.debit, precision),
      credit: roundMoney(row.credit, precision),
      balance: roundMoney(row.balance, precision),
    })),
    totalDebit: roundMoney(sum(rows, 'debit'), precision),
    totalCredit: roundMoney(sum(rows, 'credit'), precision),
    closingBalance: roundMoney(rows.length ? rows[rows.length - 1].balance : entry.openingBalance, precision),
  };
};

const accountRows = (report) => [
  ['Jurnal Transaksi Akun', safeCell(`${report.account.accountNumber} ${report.account.name}`)],
  ['Periode', `${date(report.startDate)} s.d. ${date(report.endDate)}`],
  ['Pencarian', safeCell(report.search || '-')],
  ['Saldo awal', report.openingBalance],
  [],
  ['Tanggal', 'No. jurnal', 'Keterangan', 'Debit', 'Kredit', 'Saldo berjalan'],
  ...report.rows.map((row) => [
    row.date,
    safeCell(String(row.number)),
    safeCell(row.description),
    row.debit,
    row.credit,
    row.balance,
  ]),
  ['Total', '', '', report.totalDebit, report.totalCredit, report.closingBalance],
];

const html = (
  company,
  title,
  subtitle,
  headers,
  rows,
  precision
) => `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>
${REPORT_PDF_HEADER_STYLES}${REPORT_PDF_THEME_STYLES}
body{font-family:Arial,sans-serif;font-size:10px;margin:20px}td,th{padding:5px;border-bottom:1px solid #ddd;text-align:left}
td.number{text-align:right}thead{display:table-header-group}
</style></head><body>${reportPdfHeaderHtml(company, title, subtitle)}<div class="content"><table><thead><tr>${headers
  .map((h) => `<th>${escapeHtml(h)}</th>`)
  .join('')}</tr></thead>
<tbody>${rows
  .map(
    (row) =>
      `<tr>${row
        .map(
          (cell) =>
            `<td class="${typeof cell === 'number' ? 'number' : ''}">${
              typeof cell === 'number' ? formatMoney(cell, precision) : escapeHtml(cell)
            }</td>`
        )
        .join('')}</tr>`
  )
  .join('')}</tbody></table></div></body></html>`;

const journalPdf = (report, company) =>
  html(
    company,
    'Detail Jurnal',
    `${report.number} · ${report.date} · ${report.source} · Dokumen ${report.sourceDocument} · ${report.type}`,
    ['Kode akun', 'Nama akun', 'Keterangan', 'Debit', 'Kredit'],
    journalRows(report).slice(8),
    report.precision
  );
const accountPdf = (report, company) =>
  html(
    company,
    'Jurnal Transaksi Akun',
    `${report.account.accountNumber} ${report.account.name} · ${date(report.startDate)} s.d. ${date(
      report.endDate
    )} · Pencarian: ${report.search || '-'} · Saldo awal: ${formatMoney(report.openingBalance, report.precision)}`,
    ['Tanggal', 'No. jurnal', 'Keterangan', 'Debit', 'Kredit', 'Saldo berjalan'],
    accountRows(report).slice(6),
    report.precision
  );

module.exports = { journalReport, journalRows, journalPdf, accountReport, accountRows, accountPdf };
