/** Pure builders for the two PRO-197 detail exports. Amounts are summed before rounding. */
const moment = require('moment');
const { roundMoney, formatMoney } = require('../../utils/money');
const { getSourceLabel } = require('./journal.source');
const { safeCell, escapeHtml } = require('./journal.export');
const { REPORT_PDF_HEADER_STYLES, REPORT_PDF_THEME_STYLES, reportPdfHeaderHtml } = require('../../utils/reportPdfLayout');

const date = (value) => (value ? moment(value).format('DD/MM/YYYY') : '-');
const excelDate = (value) => (value ? new Date(`${moment(value).format('YYYY-MM-DD')}T00:00:00.000Z`) : '');
const sum = (rows, key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
const TYPE_LABELS = {
  DEFAULT: 'Jurnal Umum',
  TRANSFER_MONEY: 'Transfer Uang',
  RECEIVE_MONEY: 'Terima Uang',
  SEND_MONEY: 'Kirim Uang',
  OPENING_BALANCE: 'Saldo Awal',
  EXPENSE: 'Biaya',
  CLOSING: 'Tutup Buku',
};

const journalReport = (journal, precision) => {
  const lines = journal.transactionDetail || [];
  const debit = sum(lines, 'debit');
  const credit = sum(lines, 'credit');
  return {
    number: String(journal.transactionNumber || journal.referenceNumber || '-'),
    date: date(journal.transactionDate),
    transactionDate: journal.transactionDate,
    source: getSourceLabel(journal.sourceType),
    sourceDocument: journal.sourceDocumentNumber || journal.asset?.code || journal.referenceNumber || '-',
    type: TYPE_LABELS[journal.transactionType] || journal.transactionType || '-',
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
const journalSheetRows = (report) => {
  const rows = journalRows(report);
  rows[1][1] = excelDate(report.transactionDate);
  return rows;
};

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
      transactionDate: row.transactionDate,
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
  ['Pencarian', safeCell(report.search || '')],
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
const accountSheetRows = (report) => {
  const rows = accountRows(report);
  report.rows.forEach((row, index) => {
    rows[6 + index][0] = excelDate(row.transactionDate);
  });
  return rows;
};

const html = (
  company,
  title,
  subtitle,
  metadata,
  headers,
  rows,
  precision
) => `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>
${REPORT_PDF_HEADER_STYLES}${REPORT_PDF_THEME_STYLES}
body{font-family:Arial,sans-serif;font-size:10px}td,th{padding:5px;border-bottom:1px solid #ddd;text-align:left}
td.number{text-align:right}thead{display:table-header-group}
tr.report-heading th,tr.metadata th{background:white;color:#0f172a;border:0;padding:0}
.meta-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px 14px;padding:12px 0 16px}
.meta-cell{background:#f8fafc;padding:7px;min-width:0;overflow-wrap:anywhere}
.meta-label{display:block;color:#64748b;font-size:8px;font-weight:bold;text-transform:uppercase;margin-bottom:3px}
.meta-value{display:block;font-size:10px;font-weight:normal}
.report-heading .period{white-space:normal;overflow-wrap:anywhere}
</style></head><body><table><thead><tr class="report-heading"><th colspan="${headers.length}">${reportPdfHeaderHtml(
  company,
  title,
  subtitle
)}</th></tr><tr class="metadata"><th colspan="${headers.length}"><div class="meta-grid">${metadata
  .map(
    ([label, value]) =>
      `<div class="meta-cell"><span class="meta-label">${escapeHtml(label)}</span><span class="meta-value">${escapeHtml(
        value
      )}</span></div>`
  )
  .join('')}</div></th></tr><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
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
  .join('')}</tbody></table></body></html>`;

const journalPdf = (report, company) =>
  html(
    company,
    'Detail Jurnal',
    `#${report.number}`,
    [
      ['No. Jurnal', report.number],
      ['Tanggal', report.date],
      ['Dokumen sumber', report.sourceDocument],
      ['Jenis transaksi', report.type],
      ['Sumber', report.source],
      ['Catatan', report.notes || '-'],
      ['Selisih', formatMoney(report.difference, report.precision)],
    ],
    ['Kode akun', 'Nama akun', 'Keterangan', 'Debit', 'Kredit'],
    journalRows(report).slice(8),
    report.precision
  );
const accountPdf = (report, company) =>
  html(
    company,
    'Jurnal Transaksi',
    `${report.account.accountNumber} · ${report.account.name}`,
    [
      ['Kode akun', report.account.accountNumber],
      ['Nama akun', report.account.name],
      ['Periode', `${date(report.startDate)} s.d. ${date(report.endDate)}`],
      ...(report.search ? [['Pencarian', report.search]] : []),
      ['Saldo awal', formatMoney(report.openingBalance, report.precision)],
    ],
    ['Tanggal', 'No. jurnal', 'Keterangan', 'Debit', 'Kredit', 'Saldo berjalan'],
    accountRows(report).slice(6),
    report.precision
  );

module.exports = {
  journalReport,
  journalRows,
  journalSheetRows,
  journalPdf,
  accountReport,
  accountRows,
  accountSheetRows,
  accountPdf,
};
