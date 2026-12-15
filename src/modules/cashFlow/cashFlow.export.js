const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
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
  'LAPORAN ARUS KAS',
  companyName || '',
  `PERIODE ${day(report.startDate)} S/D ${day(report.endDate)}`,
  '(dalam Rupiah)',
];

const fileName = (report, ext) =>
  `arus-kas-${moment(report.startDate).format('YYYYMMDD')}-${moment(report.endDate).format('YYYYMMDD')}.${ext}`;

/**
 * Rows of the statement below the headings.
 * @returns {Array<{kind: string, name: string, amount: number|null}>}
 */
const sheetRows = (report) => {
  const lines = (list) => list.map(({ label, amount }) => ({ kind: 'account', name: label, amount }));
  return [
    { kind: 'section', name: 'Arus Kas dari Aktivitas Operasi', amount: null },
    { kind: 'account', name: 'Laba Bersih', amount: report.operating.netProfit },
    ...lines(report.operating.lines),
    { kind: 'subtotal', name: 'Kas Bersih dari Aktivitas Operasi', amount: report.operating.total },
    { kind: 'section', name: 'Arus Kas dari Aktivitas Investasi', amount: null },
    ...lines(report.investing.lines),
    { kind: 'subtotal', name: 'Kas Bersih dari Aktivitas Investasi', amount: report.investing.total },
    { kind: 'section', name: 'Arus Kas dari Aktivitas Pendanaan', amount: null },
    ...lines(report.financing.lines),
    { kind: 'subtotal', name: 'Kas Bersih dari Aktivitas Pendanaan', amount: report.financing.total },
    { kind: 'subtotal', name: 'Kenaikan / (Penurunan) Kas Bersih', amount: report.netChange },
    { kind: 'account', name: 'Kas & Bank Awal Periode', amount: report.opening },
    { kind: 'total', name: 'Kas & Bank Akhir Periode', amount: report.closing },
  ];
};

const toHtml = (report, companyName) => {
  const [title, , period, currency] = headerLines(report, companyName);
  const body = sheetRows(report)
    .map(
      (row) =>
        `<tr class="${row.kind}"><td>${escapeHtml(row.name)}</td><td class="right ${row.amount < 0 ? 'minus' : ''}">${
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
  tr.section td { font-weight: bold; background: #f0f4fc; }
  tr.subtotal td { font-weight: bold; }
  tr.total td { font-weight: bold; background: #e3eaf8; }
${REPORT_PDF_HEADER_STYLES}
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(companyName, title, period)}<div class="content"><p>${escapeHtml(currency)}</p>
<table><thead><tr><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${body}</tbody></table></div>
</body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(
    toHtml(report, companyName),
    reportPdfOptions(companyName, 'Laporan Arus Kas', headerLines(report, companyName)[2])
  );

const tableRows = (report) => sheetRows(report).map((row) => [row.name, row.amount === null ? '' : row.amount]);

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const sheet = [
    ...headerLines(report, companyName).map((line) => [line]),
    [],
    ['Keterangan', 'Jumlah'],
    ...tableRows(report),
  ];
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision, report.negativeFormat);
  ws['!cols'] = [{ wch: 50 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Arus kas');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report) =>
  new Promise((resolve, reject) => {
    stringify([['Keterangan', 'Jumlah'], ...tableRows(report)], { delimiter: ',' }, (err, output) =>
      err ? reject(err) : resolve(output)
    );
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName, sheetRows };
