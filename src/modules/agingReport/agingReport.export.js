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
  'No. faktur',
  'Tanggal',
  'Jatuh tempo',
  'Hari terlambat',
  'Kelompok umur',
  'Tagihan neto',
  'Dibayar',
  'Retur / kredit',
  'Sisa faktur',
];
const invoiceRow = (row) => [
  row.transactionNumber,
  row.transactionDate,
  row.dueDate,
  row.daysPastDue,
  AGING_BUCKETS.find(({ key }) => key === row.agingBucket)?.label || row.agingBucket,
  row.originalAmount,
  row.paidAmount,
  row.returnedAmount + row.creditAppliedAmount,
  row.remainingAmount,
];
const identityOf = (company) => (typeof company === 'string' ? { name: company } : company || {});
const detailRows = (report) =>
  report.rows.flatMap((group) => [
    { type: 'group', values: [group.name] },
    ...group.invoices.map((invoice) => ({ type: 'invoice', values: invoiceRow(invoice) })),
    { type: 'subtotal', values: ['Subtotal sisa', ...Array(7).fill(''), group.total] },
  ]);
const notes = (report) => [
  checkText(report),
  ...(report.outsideAging || []).map((row) => `${row.label}: ${amount(row.amount, report.precision)}`),
];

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
    `Per ${report.asOf}${report.tagLabels?.length ? ` | Tag: ${report.tagLabels.join(', ')}` : ''}`
  )}<div class="content"><div class="currency">(Dinyatakan dalam Rupiah)</div><table><thead><tr>${headings
    .map((label, index) => `<th class="${index ? 'money' : ''}">${escape(label)}</th>`)
    .join('')}</tr></thead><tbody>${matrix}${percentages}</tbody></table>${
    !report.rows.length ? `<p>Tidak ada ${report.kind === 'receivable' ? 'piutang' : 'hutang'} per ${report.asOf}.</p>` : ''
  }${notes(report)
    .map((note) => `<p class="note">${escape(note)}</p>`)
    .join('')}<section class="appendix"><h2>Rincian per faktur</h2>${
    appendix
      ? `<table class="detail"><thead><tr><th>Faktur</th><th>Tanggal</th><th>Jatuh tempo</th><th>Hari</th><th>Kelompok umur</th><th class="money">Tagihan neto</th><th class="money">Dibayar</th><th class="money">Retur / kredit</th><th class="money">Sisa faktur</th></tr></thead><tbody>${appendix}</tbody></table>`
      : '<p>Tidak ada faktur.</p>'
  }</section></div></body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), {
    ...reportPdfOptions(
      companyName,
      titleOf(report),
      `Per ${report.asOf}${report.tagLabels?.length ? ` | Tag: ${report.tagLabels.join(', ')}` : ''}`
    ),
    continuationHeader: null,
    landscape: true,
  });

/** The same summary and grouped detail order is used by Excel and CSV. */
const exportMeta = (report, company) => {
  const identity = identityOf(company);
  return [
    ['Perusahaan', identity.name || ''],
    ['Alamat', identity.address || ''],
    ['Laporan', titleOf(report)],
    ['Per tanggal', report.asOf],
    ...(report.tagLabels?.length ? [['Tag', report.tagLabels.join(', ')]] : []),
    ['Mata uang', 'IDR (Rupiah)'],
  ];
};
const reconciliationRows = (report) => [
  ['Pencocokan dengan buku besar', ''],
  ['Saldo faktur', report.reconciliation.invoiceBalance],
  ['Saldo buku besar', report.reconciliation.ledgerBalance],
  ['Selisih', report.reconciliation.difference],
  ['Status', report.reconciliation.status === 'MATCHED' ? 'Cocok' : 'Selisih'],
  ...(report.outsideAging || []).map((row) => [row.label, row.amount]),
];
const excelDate = (value) => (value ? new Date(`${day(value)}T00:00:00.000Z`) : null);

/** @returns {Promise<Buffer>} Two sheets: grouped summary and grouped invoice detail. */
const toXlsx = async (report, company) => {
  const workbook = new ExcelJS.Workbook();
  const moneyFormat = excelSignedMoneyFormat(report.precision, 'parentheses');
  const addSheet = (name, headers) => {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 7 }] });
    exportMeta(report, company).forEach((row) => sheet.addRow(row));
    sheet.addRow([]);
    const header = sheet.addRow(headers);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF244496' } };
    sheet.columns.forEach((column, index) => {
      column.width = index === 0 ? 34 : 19;
    });
    return sheet;
  };
  const summary = addSheet('Ringkasan', headings);
  summaryRows(report).forEach((values, index) => {
    const row = summary.addRow(values);
    if (index === report.rows.length) row.font = { bold: true };
    keys.forEach((key, column) => {
      row.getCell(column + 2).numFmt = moneyFormat;
    });
  });
  const percentages = summary.addRow(['% dari total', ...keys.map((key) => report.percentages[key] / 100)]);
  percentages.font = { bold: true };
  keys.forEach((key, column) => {
    percentages.getCell(column + 2).numFmt = '0.##%';
  });
  summary.addRow([]);
  reconciliationRows(report).forEach(([label, value]) => {
    const row = summary.addRow([label, value]);
    if (typeof value === 'number') row.getCell(2).numFmt = moneyFormat;
  });

  const detail = addSheet('Rincian', invoiceHeadings);
  detail.getColumn(1).width = 32;
  detail.getColumn(2).width = 17;
  detail.getColumn(3).width = 17;
  detail.getColumn(5).width = 23;
  detailRows(report).forEach(({ type, values }) => {
    if (type === 'group') {
      const row = detail.addRow(values);
      row.font = { bold: true };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF8' } };
      return;
    }
    const row = detail.addRow(
      type === 'invoice' ? [values[0], excelDate(values[1]), excelDate(values[2]), ...values.slice(3)] : values
    );
    if (type === 'subtotal') row.font = { bold: true };
    if (type === 'invoice') {
      row.getCell(1).numFmt = '@';
      [2, 3].forEach((column) => {
        row.getCell(column).numFmt = 'dd mmm yyyy';
      });
    }
    [6, 7, 8, 9].forEach((column) => {
      if (typeof row.getCell(column).value === 'number') row.getCell(column).numFmt = moneyFormat;
    });
  });
  return workbook.xlsx.writeBuffer();
};

/** One CSV with the same sections, using safe text and numeric amounts. */
const toCsv = (report, company) => {
  const records = [
    ...exportMeta(report, company),
    [],
    ['Ringkasan'],
    headings,
    ...summaryRows(report),
    ['% dari total', ...keys.map((key) => report.percentages[key])],
    [],
    ...reconciliationRows(report),
    [],
    ['Rincian'],
    invoiceHeadings,
    ...detailRows(report).map(({ type, values }) =>
      type === 'invoice'
        ? [
            String(values[0]).match(/^0\d+$/) ? `'${values[0]}` : values[0],
            day(values[1]),
            day(values[2]),
            ...values.slice(3),
          ]
        : values
    ),
  ];
  const cell = (value) => `"${String(typeof value === 'number' ? value : safeCsvCell(value ?? '')).replace(/"/g, '""')}"`;
  return String.fromCharCode(0xfeff) + records.map((row) => row.map(cell).join(',')).join('\r\n');
};

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName };
