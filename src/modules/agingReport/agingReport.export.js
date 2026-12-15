/* eslint-disable no-param-reassign */
const moment = require('moment-timezone');
const ExcelJS = require('exceljs');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { formatSignedMoney, excelSignedMoneyFormat } = require('../../utils/money');
const { AGING_BUCKETS, APP_TIMEZONE } = require('../purchaseBill/purchaseBill.aging');

const escape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const titleOf = (report) => (report.kind === 'receivable' ? 'Laporan umur piutang' : 'Laporan umur hutang');
const fileName = (report, ext) => `umur-${report.kind === 'receivable' ? 'piutang' : 'hutang'}-${report.asOf}.${ext}`;
const day = (value) => (value ? moment.tz(value, APP_TIMEZONE).format('YYYY-MM-DD') : '');
const amount = (value, precision) => (value === 0 ? '-' : formatSignedMoney(value, precision, 'parentheses'));
const keys = [...AGING_BUCKETS.map(({ key }) => key), 'total'];
const headings = ['Pelanggan / vendor', ...AGING_BUCKETS.map(({ label }) => label), 'Total'];
const checkText = (report) =>
  `Cek buku besar seluruh site: ${report.reconciliation.status === 'MATCHED' ? 'Cocok' : 'Selisih'}. Saldo faktur ${amount(
    report.reconciliation.invoiceBalance,
    report.precision
  )}; buku besar ${amount(report.reconciliation.ledgerBalance, report.precision)}; selisih ${amount(
    report.reconciliation.difference,
    report.precision
  )}.`;
const summaryRows = (report) => [
  ...report.rows.map((row) => [row.name, ...keys.map((key) => row[key])]),
  ['Total', ...keys.map((key) => report.totals[key])],
];
const invoiceHeadings = [
  'Pelanggan / vendor',
  'No. faktur',
  'Tanggal',
  'Jatuh tempo',
  'Hari terlambat',
  'Kelompok umur',
  'Total',
  'Dibayar per tanggal',
  'Retur per tanggal',
  'Kredit per tanggal',
  'Sisa per tanggal',
];
const invoiceRow = (row) => [
  row.party.name,
  row.transactionNumber,
  day(row.transactionDate),
  day(row.dueDate),
  row.daysPastDue,
  AGING_BUCKETS.find(({ key }) => key === row.agingBucket)?.label || row.agingBucket,
  row.originalAmount,
  row.paidAmount,
  row.returnedAmount,
  row.creditAppliedAmount,
  row.remainingAmount,
];
const notes = (report) => {
  const warningCounts = new Map();
  (report.warnings || []).forEach((warning) => {
    const entry = warningCounts.get(warning.code) || { message: warning.message, count: 0 };
    entry.count += 1;
    warningCounts.set(warning.code, entry);
  });
  return [
    checkText(report),
    ...(report.outsideAging || []).map((row) => `${row.label}: ${amount(row.amount, report.precision)}`),
    ...[...warningCounts.values()].map(
      (warning) => `${warning.message} (${warning.count} kejadian; rincian tersedia pada laporan JSON)`
    ),
  ];
};

/** Landscape summary and invoice appendix, using the report precision for every monetary value. */
const toHtml = (report, companyName) => {
  const matrix = summaryRows(report)
    .map(
      (row) =>
        `<tr>${row
          .map(
            (value, index) =>
              `<td class="${index ? 'money' : ''} ${typeof value === 'number' && value < 0 ? 'negative' : ''}">${escape(
                index ? amount(value, report.precision) : value
              )}</td>`
          )
          .join('')}</tr>`
    )
    .join('');
  const percentages = `<tr><td>% dari total</td>${keys
    .map(
      (key) =>
        `<td class="money">${escape(
          report.percentages[key].toLocaleString('id-ID', { maximumFractionDigits: report.precision })
        )}%</td>`
    )
    .join('')}</tr>`;
  const appendix = report.rows
    .map(
      (group) =>
        `${
          report.groupBy === 'invoice' ? '' : `<tr class="group"><td colspan="9">${escape(group.name)}</td></tr>`
        }${group.invoices
          .map(
            (row) =>
              `<tr><td>${escape(row.transactionNumber)}</td><td>${day(row.transactionDate)}</td><td>${day(
                row.dueDate
              )}</td><td>${row.daysPastDue}</td><td>${escape(
                AGING_BUCKETS.find(({ key }) => key === row.agingBucket)?.label
              )}</td>${[
                row.originalAmount,
                row.paidAmount,
                row.returnedAmount + row.creditAppliedAmount,
                row.remainingAmount,
              ]
                .map(
                  (value) =>
                    `<td class="money ${value < 0 ? 'negative' : ''}">${escape(amount(value, report.precision))}</td>`
                )
                .join('')}</tr>`
          )
          .join('')}${
          report.groupBy === 'invoice'
            ? ''
            : `<tr class="total"><td colspan="8">Subtotal</td><td class="money ${
                group.total < 0 ? 'negative' : ''
              }">${escape(amount(group.total, report.precision))}</td></tr>`
        }`
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  ${REPORT_PDF_HEADER_STYLES}
  @page {size: A4 landscape; margin: 10mm 14mm 16mm;}
  body{font-family:Arial,sans-serif;font-size:10px;color:#17253b;margin:0}
  table{border-collapse:collapse;width:100%;table-layout:fixed}thead{display:table-header-group}th{background:#244496;color:white;text-align:left;padding:5px 4px}td{padding:3px 4px;border-bottom:1px solid #dbe5f8;overflow-wrap:anywhere}tr{break-inside:avoid}.money{text-align:right;font-variant-numeric:tabular-nums;font-size:9px;overflow-wrap:anywhere}.negative{color:#b42318}th:first-child{width:23%}.detail th:first-child{width:16%}.detail{font-size:9px}.total{font-weight:bold;background:#f1f5fd}h3{break-after:avoid}.appendix{break-before:page}.note{padding:10px;background:#f1f5fd}.currency{margin:6px 0 8px}.content{padding:10px 0}.banner{padding:12px 16px}.banner b{font-size:17px}.banner span{font-size:12px}.period{padding:8px 16px;font-size:11px}.group{font-weight:bold;background:#e8eef8;break-after:avoid}.note{padding:4px 8px;font-size:9px}
  ${REPORT_PDF_THEME_STYLES}</style></head><body>${reportPdfHeaderHtml(
    companyName || '',
    titleOf(report),
    `Per ${report.asOf}`
  )}<div class="content"><div class="currency">(Dinyatakan dalam Rupiah)</div><table><thead><tr>${headings
    .map((label, index) => `<th class="${index ? 'money' : ''}">${escape(label)}</th>`)
    .join('')}</tr></thead><tbody>${matrix}${percentages}</tbody></table>${
    !report.rows.length ? `<p>Tidak ada ${report.kind === 'receivable' ? 'piutang' : 'hutang'} per ${report.asOf}.</p>` : ''
  }${notes(report)
    .map((note) => `<p class="note">${escape(note)}</p>`)
    .join('')}<section class="appendix"><h2>Rincian per faktur</h2>${
    appendix
      ? `<table class="detail"><thead><tr><th>Faktur</th><th>Tanggal</th><th>Jatuh tempo</th><th>Hari</th><th>Kelompok umur</th><th class="money">Total</th><th class="money">Dibayar</th><th class="money">Retur / kredit</th><th class="money">Sisa</th></tr></thead><tbody>${appendix}</tbody></table>`
      : '<p>Tidak ada faktur.</p>'
  }</section></div></body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), {
    ...reportPdfOptions(companyName, titleOf(report), `Per ${report.asOf}`),
    continuationHeader: null,
    landscape: true,
  });

/** @returns {Promise<Buffer>} Numeric cells, two sheets and signed formats at the site precision. */
const toXlsx = async (report, companyName) => {
  const workbook = new ExcelJS.Workbook();
  const addSheet = (name, headers, rows, monetaryStart) => {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 5 }] });
    sheet.addRow([companyName || '']);
    sheet.addRow([titleOf(report)]);
    sheet.addRow([`Per ${report.asOf} (Dinyatakan dalam Rupiah)`]);
    sheet.addRow([]);
    sheet.addRow(headers).font = { bold: true };
    rows.forEach((row) => sheet.addRow(row));
    sheet.columns.forEach((column, index) => {
      column.width = index < 2 ? 28 : 20;
    });
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber <= 5) return;
      row.eachCell((cell, col) => {
        if (col >= monetaryStart && typeof cell.value === 'number')
          cell.numFmt = excelSignedMoneyFormat(report.precision, 'parentheses');
      });
    });
    return sheet;
  };
  const summary = addSheet('Ringkasan', headings, summaryRows(report), 2);
  const percentages = summary.addRow(['% dari total', ...keys.map((key) => report.percentages[key] / 100)]);
  percentages.eachCell((cell, col) => {
    if (col > 1) cell.numFmt = '0.##%';
  });
  summary.addRow([]);
  notes(report).forEach((note) => summary.addRow([note]));
  addSheet('Rincian faktur', invoiceHeadings, report.invoices.map(invoiceRow), 7);
  return workbook.xlsx.writeBuffer();
};

/** Flat invoice CSV; protect text cells against spreadsheet formula injection. */
const toCsv = (report) => {
  const cell = (value) => `"${String(typeof value === 'number' ? value : safeCsvCell(value)).replace(/"/g, '""')}"`;
  return (
    String.fromCharCode(0xfeff) +
    [invoiceHeadings, ...report.invoices.map(invoiceRow)].map((row) => row.map(cell).join(',')).join('\r\n')
  );
};

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName };
