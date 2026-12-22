const ExcelJS = require('exceljs');
const moment = require('moment-timezone');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const { PDF_COLOR } = require('../../constant/pdf');
const { roundMoney, formatMoney, excelSignedMoneyFormat, normalizePrecision } = require('../../utils/money');
const { getDisplayStatus, getSaleFlags } = require('./sale.status');

const LABEL = {
  invoices: 'Faktur Penjualan',
  quotes: 'Penawaran',
  orders: 'Pesanan Penjualan',
  payments: 'Pembayaran Masuk',
};
const day = (value) => (value ? moment.tz(value, 'Asia/Jakarta').format('YYYY-MM-DD') : '');
const money = (value) => Number(value) || 0;
const name = (value) => value?.displayName || value?.companyName || value?.name || '';
const isCancelled = (doc) => ['VOID', 'CANCELLED'].includes(doc.status);
const invoiceStatus = (doc) => {
  if (isCancelled(doc)) return 'DIBATALKAN';
  const flags = getSaleFlags(doc);
  if (flags.hasReturn) return 'Diretur';
  if (flags.isPartiallyPaid) return 'Dibayar Sebagian';
  return getDisplayStatus(doc).label;
};

const columns = {
  invoices: [
    'NO. TRANSAKSI',
    'PELANGGAN',
    'TANGGAL',
    'JATUH TEMPO',
    'DISKON',
    'TOTAL FAKTUR',
    'TERBAYAR',
    'POTONGAN RETUR',
    'SISA TAGIHAN',
    'STATUS',
  ],
  quotes: ['NO. PENAWARAN', 'PELANGGAN', 'TANGGAL', 'BERLAKU SAMPAI', 'NILAI PENAWARAN', 'STATUS'],
  orders: ['NO. PESANAN', 'PELANGGAN', 'TANGGAL', 'TARGET SELESAI', 'NILAI PESANAN', 'STATUS'],
  payments: [
    'FAKTUR',
    'TANGGAL',
    'PELANGGAN',
    'CARA BAYAR / AKUN',
    'TAG & BUKTI',
    'DIBAYAR',
    'POTONGAN PPh',
    'MASUK KAS',
    'STATUS',
  ],
};
const summaryTitle = {
  invoices: 'TOTAL SISA TAGIHAN',
  quotes: 'TOTAL NILAI PENAWARAN',
  orders: 'TOTAL NILAI PESANAN',
  payments: 'TOTAL MASUK KAS',
};
const totalIndex = { invoices: 8, quotes: 4, orders: 4, payments: 7 };
const dated = (kind, doc) => day(kind === 'payments' ? doc.paymentDate : doc.transactionDate);
const displayDay = (value) => (value ? moment(value).locale('id').format('D MMM YYYY') : '');
const displayPeriod = (dates) => (dates.length ? `${displayDay(dates[0])} - ${displayDay(dates[dates.length - 1])}` : '—');
const statusText = (status) =>
  ({
    DRAFT: 'DRAF',
    SENT: 'MENUNGGU JAWABAN',
    ACCEPTED: 'DITERIMA',
    CONFIRMED: 'DIKONFIRMASI',
    PENDING_CONFIRMATION: 'MENUNGGU KONFIRMASI',
    VOID: 'DIBATALKAN',
    CANCELLED: 'DIBATALKAN',
  }[status] ||
  status ||
  '');
const rowOf = (kind, doc) => {
  if (kind === 'invoices')
    return [
      doc.transactionNumber || '',
      name(doc.customer),
      day(doc.transactionDate),
      day(doc.dueDate),
      money(doc.discountAmount),
      money(doc.finalAmount) + money(doc.returnedAmount),
      money(doc.paidAmount),
      money(doc.returnedAmount),
      money(doc.remainingAmount),
      invoiceStatus(doc).toUpperCase(),
    ];
  if (kind === 'quotes')
    return [
      doc.transactionNumber || '',
      name(doc.customer),
      day(doc.transactionDate),
      day(doc.validUntil),
      money(doc.finalAmount),
      statusText(doc.displayStatus || doc.status),
    ];
  if (kind === 'orders')
    return [
      doc.transactionNumber || '',
      name(doc.customer),
      day(doc.transactionDate),
      day(doc.targetDate),
      money(doc.finalAmount),
      statusText(doc.displayStatus || doc.status),
    ];
  const sale = doc.sale || {};
  const method = name(doc.paymentMethod);
  const account = [doc.depositAccount?.accountNumber, name(doc.depositAccount)].filter(Boolean).join(' - ');
  const tags = (doc.tags || []).map(name).filter(Boolean);
  const evidence = (doc.attachments || []).map((attachment) => attachment.filename || attachment.name).filter(Boolean);
  return [
    sale.transactionNumber || '',
    day(doc.paymentDate),
    name(sale.customer),
    [method, account].filter(Boolean).join(' · '),
    [...tags, ...evidence].join(' · ') || '-',
    money(doc.amount),
    money(doc.withholdingAmount),
    money(doc.cashAmount ?? doc.amount),
    doc.kind === 'credit' ? 'KREDIT PELANGGAN' : 'TERCATAT',
  ];
};
const build = (kind, docs, company, query = {}, exportedAt = new Date(), precision = 2) => {
  const headers = columns[kind];
  const detail = docs.map((doc) => rowOf(kind, doc));
  const totals = headers.map((_, index) =>
    detail.reduce(
      (sum, row, rowIndex) => sum + (!isCancelled(docs[rowIndex]) && typeof row[index] === 'number' ? row[index] : 0),
      0
    )
  );
  const total = roundMoney(totals[totalIndex[kind]], precision);
  const dates = docs
    .map((doc) => dated(kind, doc))
    .filter(Boolean)
    .sort();
  const period = dates.length ? displayPeriod(dates) : [query.startDate, query.endDate].filter(Boolean).join(' - ') || '—';
  const exported = displayDay(exportedAt);
  const heading = `DAFTAR ${LABEL[kind].toUpperCase()}`;
  const rows = [
    [company.name || ''],
    [company.address || ''],
    [],
    [heading],
    [`${docs.length} dokumen sesuai filter`],
    [],
    ['JUMLAH DOKUMEN', 'PERIODE DOKUMEN', summaryTitle[kind], 'DIEKSPOR PADA'],
    [`${docs.length} dokumen`, period, `Rp ${formatMoney(total, precision)}`, exported],
    [],
    headers,
    ...detail,
    [
      'Total',
      ...headers
        .slice(1)
        .map((_, index) => (typeof detail[0]?.[index + 1] === 'number' ? roundMoney(totals[index + 1], precision) : '')),
    ],
    [],
    [`Diekspor ${exported} dari Jurnal Accounting`],
    [LABEL[kind]],
  ];
  return {
    kind,
    headers,
    detail,
    total,
    totals,
    rows,
    title: LABEL[kind],
    heading,
    period,
    exportedAt: exported,
    precision: normalizePrecision(precision),
  };
};
const toXlsx = async (report) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(report.title, { views: [{ state: 'frozen', ySplit: 12 }] });
  const width = report.headers.length;
  sheet.getColumn(1).width = 3;
  for (let i = 1; i <= width; i += 1) sheet.getColumn(i + 1).width = i === 1 ? 27 : 22;
  const put = (row, values) =>
    values.forEach((value, index) => {
      const cell = sheet.getCell(row, index + 2);
      cell.value = value;
      if (typeof value === 'number') cell.numFmt = excelSignedMoneyFormat(report.precision, 'parentheses');
      if (typeof value === 'string' && /^0\d+/.test(value)) cell.numFmt = '@';
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        cell.value = new Date(`${value}T00:00:00.000Z`);
        cell.numFmt = 'dd mmm yyyy';
      }
    });
  put(1, [report.rows[0][0]]);
  put(2, [report.rows[1][0]]);
  put(5, [report.heading]);
  put(6, [`${report.detail.length} dokumen sesuai filter`]);
  put(9, report.rows[6]);
  put(10, report.rows[7]);
  put(12, report.headers);
  report.detail.forEach((values, index) => put(index + 13, values));
  const totalRow = report.rows[report.rows.length - 4];
  put(13 + report.detail.length, totalRow);
  put(15 + report.detail.length, report.rows[report.rows.length - 2]);
  put(16 + report.detail.length, report.rows[report.rows.length - 1]);
  const navy = '071F78';
  const pale = 'E5EEFF';
  [3, 7].forEach((row) => {
    for (let col = 2; col <= width + 1; col += 1)
      sheet.getCell(row, col).border = { bottom: { style: 'thin', color: { argb: 'CAD8EF' } } };
  });
  [9, 12].forEach((row) => {
    for (let col = 2; col <= width + 1; col += 1) {
      const cell = sheet.getCell(row, col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } };
      cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 10 };
    }
  });
  [10, 13 + report.detail.length].forEach((row) => {
    for (let col = 2; col <= width + 1; col += 1) {
      const cell = sheet.getCell(row, col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: pale } };
      cell.font = { bold: true, color: { argb: navy } };
    }
  });
  sheet.getCell('B1').font = { bold: true, size: 14, color: { argb: navy } };
  sheet.getCell('B5').font = { bold: true, size: 16, color: { argb: navy } };
  sheet.getRow(12).height = 24;
  return workbook.xlsx.writeBuffer();
};
const toCsv = (report) => {
  const cell = (value) => {
    const safe = typeof value === 'number' ? value : safeCsvCell(value ?? '');
    const preserved = typeof safe === 'string' && /^0\d+/.test(safe) ? `="${safe}"` : safe;
    return `"${String(preserved).replace(/"/g, '""')}"`;
  };
  return Buffer.from(`\uFEFF${report.rows.map((row) => row.map(cell).join(',')).join('\r\n')}`, 'utf8');
};
const toPdf = async (report, company) => {
  const escape = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const display = (value) => (typeof value === 'number' ? formatMoney(value, report.precision) : value);
  const pdf = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 15mm 12mm 18mm; }
    body { font: 9px Arial,sans-serif; color:#071e55; }
    .brand { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #d3def0; padding-bottom:12px; }
    .logo { max-width:150px; max-height:55px; object-fit:contain; }
    .company { text-align:right; line-height:1.45; color:#0c347a; }
    .company strong { font-size:13px; }
    h1 { font-size:17px; color:${PDF_COLOR}; text-align:center; margin:15px 0 3px; }
    .meta { text-align:center; margin-bottom:17px; }
    table { width:100%; border-collapse:collapse; table-layout:fixed; }
    th,td { padding:7px 4px; border-bottom:1px solid #d9e2ef; overflow-wrap:anywhere; }
    th { background:${PDF_COLOR}; color:white; text-align:left; font-size:8px; }
    tr { break-inside:avoid; } td.number { text-align:right; white-space:nowrap; }
    tfoot td { font-weight:bold; color:${PDF_COLOR}; border-top:2px solid ${PDF_COLOR}; background:#e7efff; }
    .footer { position:fixed; bottom:0; left:0; right:0; color:#7f99c8; font-size:8px; border-top:1px solid #d9e2ef; padding-top:5px; display:flex; justify-content:space-between; }
  </style></head><body>
    <div class="brand">${company.logo ? `<img class="logo" src="${escape(company.logo)}" alt="">` : '<span></span>'}
      <div class="company"><strong>${escape(company.name)}</strong><br>${escape(company.address)}<br>Penjualan</div></div>
    <h1>${escape(report.heading)}</h1>
    <div class="meta">${escape(report.period)} - ${report.detail.length} dokumen sesuai filter - Dalam rupiah</div>
    <table><thead><tr>${report.headers.map((label) => `<th>${escape(label)}</th>`).join('')}</tr></thead>
    <tbody>${report.detail
      .map(
        (row) =>
          `<tr>${row
            .map((value) => `<td class="${typeof value === 'number' ? 'number' : ''}">${escape(display(value))}</td>`)
            .join('')}</tr>`
      )
      .join('')}</tbody>
    <tfoot><tr>${report.rows[report.rows.length - 4]
      .map((value) => `<td class="${typeof value === 'number' ? 'number' : ''}">${escape(display(value))}</td>`)
      .join('')}</tr></tfoot></table>
  </body></html>`;
  const footerTemplate = `<div style="width:100%;margin:0 12mm;font:8px Arial;color:#7f99c8;border-top:1px solid #d9e2ef;padding-top:4px;display:flex;justify-content:space-between"><span>Jurnal Accounting</span><span>${escape(
    report.title
  )} - Diekspor ${escape(
    report.exportedAt
  )} - Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span></div>`;
  return htmlToPdf(pdf, {
    landscape: true,
    footerTemplate,
    margin: { top: '15mm', right: '12mm', bottom: '18mm', left: '12mm' },
  });
};
module.exports = { build, rowOf, toXlsx, toCsv, toPdf };
