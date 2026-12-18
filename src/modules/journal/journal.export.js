/* eslint-disable prettier/prettier */
/**
 * Pure builders for the journal export (xlsx, csv, pdf). No mongoose, so they can be unit tested.
 * The input is the result of journalService.getAllJournalTransactions:
 * [{ transactionNumber, transactionDate, status, transactionType, sourceType, notes,
 *    transactionDetail: [{ account: { accountNumber, name } | null, description, debit, credit }],
 *    totalDebit, totalCredit, asset?: { vendor: { name } | null, location } }]
 * `precision` is the decimal places of the site (general settings, `settingService.getDecimalPrecision`).
 */
const moment = require('moment');
const { PDF_COLOR } = require('../../constant/pdf');
const { REPORT_PDF_HEADER_STYLES, REPORT_PDF_THEME_STYLES, reportPdfHeaderHtml } = require('../../utils/reportPdfLayout');
const { getSourceLabel } = require('./journal.source');
const { roundMoney, formatMoney, DEFAULT_PRECISION } = require('../../utils/money');

const HEADER = [
  'No. Jurnal',
  'Tanggal',
  'Tipe',
  'Status',
  'Sumber',
  'Catatan',
  'No. Akun',
  'Nama Akun',
  'Keterangan',
  'Debit',
  'Kredit',
  'Vendor',
  'Lokasi',
];

const formatDate = (d) => (d ? moment(d).format('DD/MM/YYYY') : '-');
const sourceLabel = (journal) => journal.sourceLabel || getSourceLabel(journal.sourceType);

/** `code - name`, plus vendor and location when the asset has them. */
const assetLine = (asset) =>
  [
    `${asset.code} - ${asset.name}`,
    asset.vendor && asset.vendor.name && `Vendor ${asset.vendor.name}`,
    asset.location && `Lokasi ${asset.location}`,
  ]
    .filter(Boolean)
    .join(' · ');

const escapeHtml = (value) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Text that starts with =, +, - or @ would be read as a formula when the file is opened in Excel (formula injection).
 * A leading single quote makes Excel show it as plain text.
 */
const safeCell = (value) => {
  if (typeof value !== 'string') return value;
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
};

/**
 * One row per detail line, followed by a total row per journal.
 * @param {Array<Object>} journals
 * @param {number} [precision=2]
 * @returns {Array<Array>} rows without the header
 */
const buildJournalRows = (journals, precision = DEFAULT_PRECISION) => {
  const round = (n) => roundMoney(n, precision);
  const rows = [];
  journals.forEach((journal) => {
    const base = [
      journal.transactionNumber || '-',
      formatDate(journal.transactionDate),
      journal.transactionType || '-',
      journal.status || '-',
      sourceLabel(journal),
      safeCell(journal.notes || ''),
    ];
    const asset = journal.asset || {};
    const assetCells = [safeCell((asset.vendor && asset.vendor.name) || ''), safeCell(asset.location || '')];
    (journal.transactionDetail || []).forEach((detail) => {
      rows.push([
        ...base,
        detail.account ? detail.account.accountNumber : '-',
        detail.account ? safeCell(detail.account.name) : '-',
        safeCell(detail.description || ''),
        round(detail.debit),
        round(detail.credit),
        ...assetCells,
      ]);
    });
    rows.push([...base.slice(0, 5), '', '', '', 'Total', round(journal.totalDebit), round(journal.totalCredit), '', '']);
  });
  return rows;
};

/** Rows for xlsx: title, period, blank line, header, data. */
const buildXlsxRows = (journals, startDate, endDate, precision = DEFAULT_PRECISION) => [
  ['Daftar Jurnal'],
  [`Periode: ${formatDate(startDate)} s.d. ${formatDate(endDate)}`],
  [],
  HEADER,
  ...buildJournalRows(journals, precision),
];

/** Rows for csv: header and data only, so it can be re-imported into other tools. */
const buildCsvRows = (journals, precision = DEFAULT_PRECISION) => [HEADER, ...buildJournalRows(journals, precision)];

const buildPdfHtml = (journals, startDate, endDate, precision = DEFAULT_PRECISION, company = '') => {
  const formatNumber = (n) => formatMoney(n, precision);
  let body = '';
  journals.forEach((journal) => {
    body += `
      <tr class="journal-header">
        <td colspan="5"><strong>${escapeHtml(journal.transactionNumber || '-')}</strong>
          &middot; ${formatDate(journal.transactionDate)} &middot; ${escapeHtml(journal.transactionType || '-')}
          &middot; ${escapeHtml(journal.status || '-')} &middot; ${escapeHtml(sourceLabel(journal))}
          ${journal.notes ? `<br/><em>${escapeHtml(journal.notes)}</em>` : ''}
          ${journal.asset ? `<br/>Aset: ${escapeHtml(assetLine(journal.asset))}` : ''}</td>
      </tr>`;
    (journal.transactionDetail || []).forEach((detail) => {
      body += `
      <tr>
        <td>${detail.account ? escapeHtml(detail.account.accountNumber) : '-'}</td>
        <td>${detail.account ? escapeHtml(detail.account.name) : '-'}</td>
        <td>${escapeHtml(detail.description || '')}</td>
        <td class="number">${detail.debit > 0 ? formatNumber(detail.debit) : '-'}</td>
        <td class="number">${detail.credit > 0 ? formatNumber(detail.credit) : '-'}</td>
      </tr>`;
    });
    body += `
      <tr class="total-row">
        <td colspan="3"><strong>Total</strong></td>
        <td class="number"><strong>${formatNumber(journal.totalDebit)}</strong></td>
        <td class="number"><strong>${formatNumber(journal.totalCredit)}</strong></td>
      </tr>`;
  });

  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/>
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; margin: 20px; }
  h2 { text-align: center; margin-bottom: 4px; }
  .period { text-align: center; color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${PDF_COLOR}; color: white; padding: 6px 8px; text-align: left; font-size: 11px; }
  td { padding: 4px 8px; border-bottom: 1px solid #eee; }
  .journal-header td { background: #f0f4fc; }
  .total-row td { background: #fafbff; }
  .number { text-align: right; }
${REPORT_PDF_HEADER_STYLES}
${REPORT_PDF_THEME_STYLES}
</style>
</head><body>
${reportPdfHeaderHtml(company, 'Daftar Jurnal', `${formatDate(startDate)} s.d. ${formatDate(endDate)}`)}
<div class="content"><table>
  <thead>
    <tr><th>No. Akun</th><th>Nama Akun</th><th>Keterangan</th><th>Debit</th><th>Kredit</th></tr>
  </thead>
  <tbody>${body}</tbody>
</table></div>
</body></html>`;
};

const exportFilename = (startDate, endDate, ext) =>
  `journal-${moment(startDate).format('YYYYMMDD')}-${moment(endDate).format('YYYYMMDD')}.${ext}`;

module.exports = {
  HEADER,
  buildJournalRows,
  buildXlsxRows,
  buildCsvRows,
  buildPdfHtml,
  exportFilename,
  escapeHtml,
  safeCell,
};
