const moment = require('moment');
const XLSX = require('xlsx');
const { stringify } = require('csv');
const {
  REPORT_PDF_HEADER_STYLES,
  REPORT_PDF_THEME_STYLES,
  reportPdfHeaderHtml,
  reportPdfOptions,
} = require('../../utils/reportPdfLayout');
const { safeCsvCell } = require('../../utils/safeCsvCell');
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
const { withReportTags } = require('../../utils/reportTagText');

const headerLines = (report, companyName) => [
  report.title || 'LAPORAN PERUBAHAN MODAL',
  companyName || '',
  withReportTags(`PERIODE ${day(report.startDate)} S/D ${day(report.endDate)}`, report),
  '(dalam Rupiah)',
];

const fileName = (report, ext) =>
  `${report.nonprofit ? 'perubahan-aset-neto' : 'perubahan-modal'}-${moment(report.startDate).format('YYYYMMDD')}-${moment(
    report.endDate
  ).format('YYYYMMDD')}.${ext}`;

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

const rowsFor = (report, companyName) => {
  const en = report.lang === 'en';
  const { view } = report;
  const rows = [[report.title], [companyName || ''], [en ? 'Amounts in IDR' : 'Dinyatakan dalam Rupiah']];
  const addSources = (data) => {
    if (data.sources?.length) {
      rows.push(
        [en ? 'Source journal lines' : 'Baris jurnal sumber'],
        [
          en ? 'Journal' : 'Jurnal',
          en ? 'Date' : 'Tanggal',
          en ? 'Account' : 'Akun',
          en ? 'Classification' : 'Klasifikasi',
          'Debit',
          'Kredit',
          en ? 'Description' : 'Keterangan',
        ]
      );
      data.sources.forEach((s) =>
        rows.push([
          String(s.journalNumber || s.journalId || ''),
          day(s.date),
          `${s.code} ${s.account}`,
          s.classificationLabel,
          s.debit,
          s.credit,
          s.memo,
        ])
      );
    }
  };
  const add = (data, caption) => {
    const table = data.tables[view];
    rows.push(
      [`${caption} · ${day(data.startDate)} – ${day(data.endDate)}`],
      table.headers.map((h, i) => (table.hints?.[i] ? `${h} (${table.hints[i]})` : h))
    );
    table.rows.forEach((r) => rows.push([...(view === 'accounts' ? [r.code] : []), r.label, ...r.values]));
    if (view === 'summary' && !data.nonprofit)
      rows.push([
        en ? 'Opening reserve is included in opening equity.' : 'Dana cadangan sudah termasuk dalam ekuitas awal.',
      ]);
    addSources(data);
    rows.push([en ? 'Closing difference vs balance sheet' : 'Selisih saldo akhir dengan Neraca', data.checks.closing]);
  };
  if (report.periods?.length) {
    if (!report.nonprofit && view === 'summary') {
      rows.push([en ? 'Description' : 'Uraian', ...report.periods.map((p) => `${day(p.startDate)} – ${day(p.endDate)}`)]);
      report.tables.summary.rows.forEach((r) =>
        rows.push([
          r.label,
          ...report.periods.map((p) => p.tables.summary.rows.find((row) => row.label === r.label)?.values[0] || 0),
        ])
      );
      addSources(report);
    } else report.periods.forEach((p) => add(p, `${day(p.startDate)} – ${day(p.endDate)}`));
  } else {
    if (report.compare) add(report.compare, en ? 'Comparison period' : 'Periode pembanding');
    add(report, en ? 'Current period' : 'Periode berjalan');
  }
  return rows;
};

const statementHtml = (report, companyName) => {
  const rows = rowsFor(report, '').slice(3);
  const count = Math.max(...rows.map((r) => r.length));
  const html = rows
    .map((r) => {
      const tag = r.length === 1 || r.every((v) => typeof v === 'string') ? 'th' : 'td';
      const label = String(r[report.view === 'accounts' ? 1 : 0] || '');
      let kind = tag === 'th' ? 'head' : '';
      if (r.length === 1) kind = 'section';
      if (/^(Total|Saldo akhir|Ekuitas akhir)/i.test(label)) kind = 'total';
      return `<tr class="${kind}">${r
        .map((v, j) => {
          const numeric = typeof v === 'number';
          const alignment = 'left';
          const value = numeric ? formatSignedMoney(v, report.precision, report.negativeFormat) : v;
          const span = j === 0 && r.length < count ? count - r.length + 1 : 1;
          return `<${tag} class="${numeric && v < 0 ? 'minus' : ''}" colspan="${span}" style="text-align:${
            numeric ? 'right' : alignment
          }">${escapeHtml(value)}</${tag}>`;
        })
        .join('')}</tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>th,td{padding:6px 8px}th{text-align:left} ${REPORT_PDF_HEADER_STYLES} ${REPORT_PDF_THEME_STYLES}</style></head><body>${reportPdfHeaderHtml(
    companyName,
    report.title,
    `${moment(report.startDate)
      .locale(report.lang || 'id')
      .format('D MMM YYYY')} s.d. ${moment(report.endDate)
      .locale(report.lang || 'id')
      .format('D MMM YYYY')}`
  )}<div class="content"><table>${html}</table></div></body></html>`;
};

const toHtml = (report, companyName) => {
  if (report.tables) return statementHtml(report, companyName);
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
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), {
    ...reportPdfOptions(companyName, report.title, headerLines(report, '')[2]),
    continuationHeader: null,
    landscape: Boolean(report.breakdown) || report.view === 'accounts' || report.view === 'matrix',
  });

const tableRows = (report) => sheetRows(report).map((row) => [row.number, row.name, row.amount === null ? '' : row.amount]);

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const sheet = report.tables
    ? rowsFor(report, companyName)
    : [
        ...headerLines(report, companyName).map((line) => [line]),
        [],
        ['Account Number', 'Keterangan', 'Jumlah'],
        ...tableRows(report),
      ];
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision, report.negativeFormat);
  ws['!cols'] = report.tables
    ? Array.from({ length: Math.max(...sheet.map((r) => r.length)) }, (_, i) => ({
        wch: i === (report.view === 'accounts' ? 1 : 0) ? 48 : 24,
      }))
    : [{ wch: 16 }, { wch: 45 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, report.nonprofit ? 'Perubahan aset neto' : 'Perubahan modal');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

/** @returns {Promise<string>} */
const toCsv = (report, companyName) =>
  new Promise((resolve, reject) => {
    stringify(
      report.tables
        ? rowsFor(report, companyName).map((r) =>
            r.map((v) => (typeof v === 'number' ? v.toFixed(report.precision) : safeCsvCell(v)))
          )
        : [['Account Number', 'Keterangan', 'Jumlah'], ...tableRows(report)],
      { delimiter: ',' },
      (err, output) => (err ? reject(err) : resolve(output))
    );
  });

module.exports = { toHtml, toPdf, toXlsx, toCsv, fileName, sheetRows };
