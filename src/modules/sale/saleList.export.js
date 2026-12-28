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
      if (typeof value === 'number' && (row < 13 || !report.moneyColumns || report.moneyColumns.includes(index)))
        cell.numFmt = excelSignedMoneyFormat(report.precision, 'parentheses');
      if (typeof value === 'number' && row >= 13 && report.moneyColumns && !report.moneyColumns.includes(index))
        cell.numFmt = '0';
      if (typeof value === 'string' && /^0\d+/.test(value)) cell.numFmt = '@';
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        cell.value = new Date(`${value}T00:00:00.000Z`);
        cell.numFmt = report.referenceLayout ? 'd mmm yyyy' : 'dd mmm yyyy';
      }
    });
  put(1, [report.rows[0][0]]);
  put(2, [report.rows[1][0]]);
  put(5, [report.heading]);
  put(6, [report.countLabel || `${report.detail.length} dokumen sesuai filter`]);
  const referenceLayouts = {
    'Retur Penjualan': {
      widths: [28, 34, 32, 19, 34, 36, 23, 26],
      groups: [
        [2, 3],
        [4, 5],
        [6, 7],
        [8, 9],
      ],
      footer: [2, 7, 8, 9],
    },
    'Piutang Usaha per Pelanggan': {
      widths: [32, 12, 23, 23, 23, 23, 23, 23, 23],
      groups: [
        [2, 3],
        [4, 6],
        [7, 8],
        [9, 10],
      ],
      footer: [2, 7, 8, 10],
    },
    'Piutang Usaha per Faktur': {
      widths: [28, 32, 18, 18, 19, 27, 23, 23, 23, 30],
      groups: [
        [2, 3],
        [4, 6],
        [7, 9],
        [10, 11],
      ],
      footer: [2, 8, 9, 11],
    },
  };
  const layout = report.referenceLayout ? referenceLayouts[report.title] : null;
  if (layout) {
    [9, 10].forEach((row) =>
      layout.groups.forEach(([start, end], index) => {
        sheet.getCell(row, start).value = report.rows[row === 9 ? 6 : 7][index];
        sheet.mergeCells(row, start, row, end);
      })
    );
  } else {
    put(9, report.rows[6]);
    put(10, report.rows[7]);
  }
  put(12, report.headers);
  report.detail.forEach((values, index) => put(index + 13, values));
  const totalRow = report.rows[report.rows.length - 4];
  put(13 + report.detail.length, totalRow);
  put(15 + report.detail.length, report.rows[report.rows.length - 2]);
  if (layout) sheet.getCell(16 + report.detail.length, layout.footer[2]).value = report.title;
  else put(16 + report.detail.length, report.rows[report.rows.length - 1]);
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
  if (layout) {
    sheet.getColumn(1).width = 1.6;
    layout.widths.forEach((columnWidth, index) => {
      sheet.getColumn(index + 2).width = columnWidth;
    });
    sheet.getColumn(width + 2).width = 1.6;
    [1, 2, 3, 5, 6, 7].forEach((row) => sheet.mergeCells(row, 2, row, width + 1));
    const footerRow = 16 + report.detail.length;
    sheet.mergeCells(footerRow, layout.footer[0], footerRow, layout.footer[1]);
    sheet.mergeCells(footerRow, layout.footer[2], footerRow, layout.footer[3]);
    if (report.title === 'Retur Penjualan') {
      const totalRowNumber = 13 + report.detail.length;
      sheet.mergeCells(totalRowNumber, 2, totalRowNumber, 7);
      sheet.mergeCells(totalRowNumber, 8, totalRowNumber, 9);
    }
    [9, 12].forEach((row) => {
      for (let col = 2; col <= width + 1; col += 1)
        sheet.getCell(row, col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1B4399' } };
    });
    sheet.getCell('B5').font = { bold: true, size: 16, color: { argb: '1B4399' } };
    const moneyValues = [
      ...report.detail.flatMap((row) => report.moneyColumns.map((index) => row[index])),
      ...report.moneyColumns.map((index) => totalRow[index]),
    ];
    const decimalPlaces = moneyValues.some((value) => typeof value === 'number' && !Number.isInteger(value))
      ? report.precision
      : 0;
    const decimals = decimalPlaces ? `.${'0'.repeat(decimalPlaces)}` : '';
    for (let row = 13; row <= 13 + report.detail.length; row += 1) {
      for (let index = 0; index < width; index += 1) {
        const cell = sheet.getCell(row, index + 2);
        if (typeof cell.value === 'number') {
          cell.numFmt = report.moneyColumns.includes(index) ? `"Rp "#,##0${decimals};-"Rp "#,##0${decimals}` : '#,##0';
        }
      }
    }
  }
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
  const display = (value, index) => {
    if (typeof value !== 'number') return value;
    if (report.referenceLayout && !report.moneyColumns.includes(index))
      return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(value);
    return formatMoney(value, report.precision);
  };
  const referenceCss = report.referenceLayout
    ? `body { font:10px Georgia,'Times New Roman',serif; }
       .company strong { font-size:14px; }
       h1 { font-size:18px; margin:17px 0 6px; }
       .meta { font-size:11px; font-weight:bold; padding-bottom:18px; border-bottom:2px solid #1B4399; margin-bottom:19px; }
       th,td { padding:8px 5px; }
       th { background:#1B4399; font-size:9px; }
       tbody td:first-child { font-weight:bold; }
       tfoot td { color:#1B4399; border-top:2px solid #1B4399; }`
    : '';
  const colgroup = report.pdfWidths
    ? `<colgroup>${report.pdfWidths.map((width) => `<col style="width:${width}%">`).join('')}</colgroup>`
    : '';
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
    ${referenceCss}
  </style></head><body>
    <div class="brand">${company.logo ? `<img class="logo" src="${escape(company.logo)}" alt="">` : '<span></span>'}
      <div class="company"><strong>${escape(company.name)}</strong><br>${escape(company.address)}<br>Penjualan</div></div>
    <h1>${escape(report.heading)}</h1>
    <div class="meta">${escape(report.period)} - ${escape(
    report.countLabel || `${report.detail.length} dokumen sesuai filter`
  )} - Dalam rupiah</div>
    <table>${colgroup}<thead><tr>${report.headers.map((label) => `<th>${escape(label)}</th>`).join('')}</tr></thead>
    <tbody>${report.detail
      .map(
        (row) =>
          `<tr>${row
            .map(
              (value, index) =>
                `<td class="${typeof value === 'number' ? 'number' : ''}">${escape(display(value, index))}</td>`
            )
            .join('')}</tr>`
      )
      .join('')}</tbody>
    <tfoot><tr>${report.rows[report.rows.length - 4]
      .map(
        (value, index) => `<td class="${typeof value === 'number' ? 'number' : ''}">${escape(display(value, index))}</td>`
      )
      .join('')}</tr></tfoot></table>
  </body></html>`;
  const footerFont = report.referenceLayout ? "Georgia,'Times New Roman',serif" : 'Arial';
  const footerTemplate = `<div style="width:100%;margin:0 12mm;font:8px ${footerFont};color:#7f99c8;border-top:1px solid #d9e2ef;padding-top:4px;display:flex;justify-content:space-between"><span>Jurnal Accounting</span><span>${escape(
    report.title
  )} - Diekspor ${escape(
    report.exportedAt
  )} - Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span></div>`;
  return htmlToPdf(pdf, {
    landscape: true,
    footerTemplate,
    margin: { top: '15mm', right: '12mm', bottom: report.referenceLayout ? '23mm' : '18mm', left: '12mm' },
  });
};
module.exports = { build, rowOf, toXlsx, toCsv, toPdf };
