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
const { buildTable, periodsOf, labelOf, detailRows } = require('./cashFlow.table');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const day = (d) => moment(d).format('DD/MM/YYYY');

const headerLines = (report, companyName) => [
  `LAPORAN ARUS KAS${report.method ? ` - METODE ${report.method === 'direct' ? 'LANGSUNG' : 'TIDAK LANGSUNG'}` : ''}`,
  companyName || '',
  `PERIODE ${day(report.startDate)} S/D ${day(report.endDate)}${
    report.tagLabels?.length ? ` | Tag: ${report.tagLabels.join(', ')}` : ''
  }`,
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
    ...(report.method === 'direct'
      ? []
      : [
          {
            kind: 'account',
            name: report.method ? 'Laba / (Rugi) Sebelum Pajak' : 'Laba Bersih',
            amount: report.operating.profitBeforeTax ?? report.operating.netProfit,
          },
        ]),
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
    ...(report.method ? [{ kind: 'account', name: 'Pengaruh Perubahan Kurs', amount: report.exchangeEffect }] : []),
    { kind: 'total', name: 'Kas & Bank Akhir Periode', amount: report.closing },
  ];
};

const reportRows = (report) => report.rows || buildTable(report).rows;
const detailHeaders = [
  'Periode',
  'Pos Laporan',
  'Tanggal',
  'Nomor Jurnal',
  'ID Jurnal',
  'Dokumen Sumber',
  'Vendor / Tenant',
  'Akun',
  'Rekening Kas',
  'Keterangan',
  'Jumlah',
];
const detailTableRows = (entries) =>
  entries.map((entry) => [
    entry.period,
    entry.label,
    day(entry.transactionDate),
    String(entry.transactionNumber ?? ''),
    entry.journalId,
    (entry.documents || []).map((doc) => `${doc.type} ${doc.transactionNumber || doc.id}`).join('; ') ||
      `${entry.sourceType || ''} ${entry.sourceId || ''}`.trim(),
    entry.party || '',
    entry.account ? `${entry.account.accountNumber || ''} ${entry.account.name || ''}`.trim() : '',
    (entry.cashAccounts || []).map((account) => `${account.accountNumber || ''} ${account.name || ''}`.trim()).join('; '),
    entry.description,
    entry.amount,
  ]);

const reconciliationLines = [
  ['bankBalance', 'Kas dan bank di Neraca'],
  ['midtransAdjustment', 'Penyesuaian Midtrans belum cair'],
  ['transitAdjustment', 'Penyesuaian Ayat Silang Bank'],
  ['otherAdjustment', 'Penyesuaian cakupan akun lainnya'],
  ['ledgerClosing', 'Saldo Buku Besar setelah penyesuaian'],
  ['directClosing', 'Kas akhir metode langsung'],
  ['directDifference', 'Selisih metode langsung'],
  ['indirectClosing', 'Kas akhir metode tidak langsung'],
  ['indirectDifference', 'Selisih metode tidak langsung'],
  ['reviewReceipts', 'Penerimaan perlu ditinjau'],
  ['reviewPayments', 'Pembayaran perlu ditinjau'],
  ['directOperating', 'Kas operasi metode langsung'],
  ['indirectOperating', 'Kas operasi metode tidak langsung'],
  ['operatingDifference', 'Selisih kas operasi'],
];

const tablesOf = (report) => {
  const detailed = report.detail === 'detailed';
  const { columns, rows } = report.rows ? report : buildTable(report);
  const tables = [
    {
      name: 'Arus kas',
      headers: [...(detailed ? ['Kode', 'Nama akun'] : ['Keterangan']), ...columns.map((col) => col.label)],
      rows: rows.map((row) => [...(detailed ? [row.code || ''] : []), row.name, ...row.values]),
      kinds: rows.map((row) => row.kind),
    },
  ];
  const periods = periodsOf(report);
  if (report.includeAccounts !== false) {
    const accountRow = (value, account, total = false) => [
      labelOf(value),
      total ? '' : account.accountNumber,
      total ? 'Total' : account.name,
      account.opening,
      account.cashIn,
      account.cashOut,
      account.closing,
    ];
    tables.push({
      name: 'Saldo per rekening',
      headers: ['Periode', 'Kode', 'Rekening', 'Saldo awal', 'Masuk', 'Keluar', 'Saldo akhir'],
      rows: periods.flatMap((value) => [
        ...value.cashAccounts.map((account) => accountRow(value, account)),
        accountRow(value, value.cashAccountTotals, true),
      ]),
    });
  }
  if (report.includeReconciliation !== false)
    tables.push({
      name: 'Rekonsiliasi',
      headers: ['Keterangan', ...periods.map(labelOf)],
      rows: reconciliationLines.map(([key, label]) => [label, ...periods.map((value) => value.reconciliation[key])]),
    });
  if (report.includeNonCash)
    tables.push({
      name: 'Transaksi nonkas',
      headers: ['Periode', 'Tanggal', 'Nomor Jurnal', 'Akun', 'Keterangan', 'Jumlah'],
      rows: periods.flatMap((value) =>
        value.nonCashTransactions.map((entry) => [
          labelOf(value),
          day(entry.transactionDate),
          String(entry.transactionNumber || entry.journalId),
          entry.accounts.map((account) => [account.accountNumber, account.name].join(' ')).join(', '),
          entry.description,
          entry.amount,
        ])
      ),
    });
  if (report.includeTransactions)
    tables.push({ name: 'Rincian Jurnal', headers: detailHeaders, rows: detailTableRows(detailRows(report)) });
  return tables;
};

const toHtml = (report, companyName) => {
  const [title, , period, currency] = headerLines(report, companyName);
  const money = (value) => formatSignedMoney(value, report.precision, report.negativeFormat);
  const tables = tablesOf(report)
    .map(({ name, headers, rows, kinds }, i) => {
      const render = (value, index) => {
        if (typeof value !== 'number') return `<td>${escapeHtml(value)}</td>`;
        return `<td class="right">${headers[index] === '%' ? `${value}%` : money(value)}</td>`;
      };
      const body = rows.map((row, index) => `<tr class="${kinds?.[index] || ''}">${row.map(render).join('')}</tr>`).join('');
      return `${i ? `<h2>${escapeHtml(name)}</h2>` : ''}<table class="${
        name === 'Rincian Jurnal' ? 'details' : ''
      }"><thead><tr>${headers
        .map((label) => `<th>${escapeHtml(label)}</th>`)
        .join('')}</tr></thead><tbody>${body}</tbody></table>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, sans-serif; font-size: ${report.months?.length > 8 ? 8 : 10}px; color: #222; margin: 12px; }
  .head { text-align: center; line-height: 1.5; margin-bottom: 12px; } .head:first-line { font-size: 14px; font-weight: bold; }
  h2 { font-size: 12px; break-after: avoid; margin: 18px 0 6px; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; }
  th { background: ${PDF_COLOR}; color: #fff; padding: 5px 3px; text-align: left; }
  td { padding: 4px 3px; border-bottom: 1px solid #eee; overflow-wrap: anywhere; } .right { text-align: right; white-space: nowrap; }
  tr { break-inside: avoid; } .details { font-size: 7px; table-layout: fixed; } .details th { overflow-wrap: anywhere; }
  tr.section td { font-weight: bold; background: #f0f4fc; }
  tr.subtotal td { font-weight: bold; } tr.total td { font-weight: bold; background: #e3eaf8; }
${REPORT_PDF_HEADER_STYLES}
${REPORT_PDF_THEME_STYLES}</style></head><body>
${reportPdfHeaderHtml(companyName, title, period)}<div class="content"><p>${escapeHtml(currency)}</p>
${tables}</div></body></html>`;
};

/** @returns {Promise<Buffer>} */
const toPdf = (report, companyName) =>
  htmlToPdf(toHtml(report, companyName), {
    ...reportPdfOptions(companyName, headerLines(report, companyName)[0], headerLines(report, companyName)[2]),
    format: report.months?.length > 6 ? 'A3' : 'A4',
    landscape: (report.months || report.years)?.length > 3 || report.detail === 'detailed' || report.includeTransactions,
  });

/** @returns {Buffer} */
const toXlsx = (report, companyName) => {
  const wb = XLSX.utils.book_new();
  tablesOf(report).forEach(({ name, headers, rows }, index) => {
    const intro = index ? [] : [...headerLines(report, companyName).map((line) => [line]), []];
    const sheet = [...intro, headers, ...rows];
    const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet(sheet), report.precision, report.negativeFormat);
    const percent = headers.indexOf('%');
    if (percent >= 0)
      rows.forEach((row, i) => {
        const cell = ws[XLSX.utils.encode_cell({ r: i + intro.length + 1, c: percent })];
        if (cell && cell.t === 'n') {
          cell.v /= 100;
          cell.z = '0%';
        }
      });
    ws['!cols'] = headers.map((label) => ({
      wch: ['Nama akun', 'Akun', 'Keterangan', 'Pos Laporan', 'Rekening Kas'].includes(label) ? 48 : 32,
    }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
};

const csvText = (rows) =>
  new Promise((resolve, reject) => {
    const safe = (value) =>
      typeof value === 'string' && /^\s*[=+@-]/.test(value) && !/^-\d+%$/.test(value) ? `'${value}` : value;
    stringify(
      rows.map((row) => row.map(safe)),
      { delimiter: ',' },
      (err, output) => (err ? reject(err) : resolve(output))
    );
  });
const toCsv = (report) =>
  csvText(
    tablesOf(report).flatMap(({ name, headers, rows }, index) => [
      ...(index ? [[], [name]] : []),
      headers,
      ...rows.map((row) => row.map((value, i) => (headers[i] === '%' && value != null ? `${String(value)}%` : value))),
    ])
  );
const transactionsCsv = (entries) => csvText([detailHeaders, ...detailTableRows(entries)]);

module.exports = { toHtml, toPdf, toXlsx, toCsv, transactionsCsv, fileName, sheetRows, reportRows, detailRows };
