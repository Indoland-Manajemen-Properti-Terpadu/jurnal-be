const moment = require('moment-timezone');
const { roundMoney, formatMoney, normalizePrecision } = require('../../utils/money');

const day = (value) => (value ? moment.tz(value, 'Asia/Jakarta').format('YYYY-MM-DD') : '');
const displayDay = (value) => (value ? moment(value).locale('id').format('D MMM YYYY') : '');
const amount = (value) => Number(value) || 0;
const sum = (rows, index, precision) =>
  roundMoney(
    rows.reduce((total, row) => total + amount(row[index]), 0),
    precision
  );
const name = (customer) => customer?.displayName || customer?.companyName || customer?.name || '';
const status = {
  DRAFT: 'DRAF',
  PENDING_APPROVAL: 'MENUNGGU PERSETUJUAN',
  REJECTED: 'DITOLAK',
  ISSUED: 'TERBIT',
  COMPLETED: 'SELESAI',
  VOID: 'DIBATALKAN',
};
const agingLabel = {
  current: 'Belum jatuh tempo',
  days1to30: '1–30 hari',
  days31to60: '31–60 hari',
  days61to90: '61–90 hari',
  over90: '> 90 hari',
};
const PDF_WIDTHS = {
  'Retur Penjualan': [16, 14, 13, 8, 14, 18, 9, 8],
  'Piutang Usaha per Pelanggan': [15, 6, 11, 11, 11, 11, 11, 12, 12],
  'Piutang Usaha per Faktur': [18, 10, 8, 8, 6, 9, 11, 11, 11, 8],
};

const buildReport = ({
  title,
  headers,
  detail,
  totalRow,
  company,
  period,
  countUnit,
  summaryCount,
  summaryTotal,
  summaryTitle,
  exportedAt,
  precision,
  moneyColumns,
}) => {
  const exported = displayDay(exportedAt);
  const countLabel = `${detail.length} ${countUnit} sesuai filter`;
  const heading = `DAFTAR ${title.toUpperCase()}`;
  const rows = [
    [company.name || ''],
    [company.address || ''],
    [],
    [heading],
    [countLabel],
    [],
    [summaryCount, period.startsWith('Per ') ? 'POSISI PIUTANG' : 'PERIODE DOKUMEN', summaryTitle, 'DIEKSPOR PADA'],
    [`${detail.length} ${countUnit}`, period, `Rp ${formatMoney(summaryTotal, precision)}`, exported],
    [],
    headers,
    ...detail,
    totalRow,
    [],
    [`Diekspor ${exported} dari Jurnal Accounting`],
    [title],
  ];
  return {
    title,
    heading,
    headers,
    detail,
    rows,
    total: summaryTotal,
    period,
    countLabel,
    exportedAt: exported,
    precision: normalizePrecision(precision),
    moneyColumns,
    referenceLayout: true,
    pdfWidths: PDF_WIDTHS[title],
  };
};

const buildReturns = (docs, company, exportedAt = new Date(), precision = 2) => {
  const headers = [
    'NO. RETUR',
    'FAKTUR SUMBER',
    'PELANGGAN',
    'TANGGAL',
    'ALASAN RETUR',
    'PENYELESAIAN',
    'NILAI RETUR',
    'STATUS',
  ];
  const detail = docs.map((doc) => [
    doc.transactionNumber || '',
    doc.saleNumber || doc.sale?.transactionNumber || '',
    name(doc.customer),
    day(doc.transactionDate),
    doc.reason || '',
    doc.settlement === 'CUSTOMER_CREDIT' ? 'Kredit pelanggan' : 'Potong tagihan',
    amount(doc.finalAmount),
    status[doc.displayStatus] || doc.displayStatus || '',
  ]);
  const counted = detail.filter((row) => ['TERBIT', 'SELESAI'].includes(row[7]));
  const total = sum(counted, 6, precision);
  const dates = detail
    .map((row) => row[3])
    .filter(Boolean)
    .sort();
  const period = dates.length
    ? `${displayDay(dates[0])}${dates[0] === dates[dates.length - 1] ? '' : ` - ${displayDay(dates[dates.length - 1])}`}`
    : '—';
  return buildReport({
    title: 'Retur Penjualan',
    headers,
    detail,
    totalRow: ['Total terbit dan selesai', '', '', '', '', '', total, ''],
    company,
    period,
    countUnit: 'dokumen',
    summaryCount: 'JUMLAH DOKUMEN',
    summaryTotal: total,
    summaryTitle: 'TOTAL TERBIT DAN SELESAI',
    exportedAt,
    precision,
    moneyColumns: [6],
  });
};

const buildReceivables = (view, data, company, asOf, exportedAt = new Date()) => {
  const { precision } = data;
  const customers = view === 'customers';
  const title = customers ? 'Piutang Usaha per Pelanggan' : 'Piutang Usaha per Faktur';
  const headers = customers
    ? ['PELANGGAN', 'FAKTUR', 'BELUM JATUH TEMPO', '1–30 HARI', '31–60 HARI', '61–90 HARI', '> 90 HARI', 'TOTAL', 'KREDIT']
    : [
        'NO. FAKTUR',
        'PELANGGAN',
        'TANGGAL',
        'JATUH TEMPO',
        'TELAT (HARI)',
        'KELOMPOK UMUR',
        'TOTAL',
        'DIBAYAR',
        'SISA',
        'TERAKHIR DIKIRIM',
      ];
  const detail = customers
    ? data.data.map((row) => [
        name(row.customer),
        row.invoiceCount,
        row.aging.current.amount,
        row.aging.days1to30.amount,
        row.aging.days31to60.amount,
        row.aging.days61to90.amount,
        row.aging.over90.amount,
        row.total,
        row.credit,
      ])
    : data.data.map((row) => [
        row.transactionNumber || '',
        name(row.customer),
        day(row.transactionDate),
        day(row.dueDate),
        row.daysPastDue || 0,
        row.excludedFromAging ? 'Belum masuk umur' : agingLabel[row.aging] || '',
        amount(row.finalAmount) + amount(row.returnedAmount),
        amount(row.paidAmount),
        amount(row.remainingAmount),
        row.lastInvoiceEmailAt ? displayDay(row.lastInvoiceEmailAt) : 'Belum pernah',
      ]);
  const totalRow = customers
    ? ['Total', ...Array.from({ length: 8 }, (_, index) => sum(detail, index + 1, precision))]
    : ['Total', '', '', '', '', '', sum(detail, 6, precision), sum(detail, 7, precision), sum(detail, 8, precision), ''];
  return buildReport({
    title,
    headers,
    detail,
    totalRow,
    company,
    period: `Per ${displayDay(asOf)}`,
    countUnit: customers ? 'pelanggan' : 'faktur',
    summaryCount: customers ? 'JUMLAH PELANGGAN' : 'JUMLAH FAKTUR',
    summaryTotal: customers ? totalRow[7] : totalRow[8],
    summaryTitle: 'TOTAL PIUTANG',
    exportedAt,
    precision,
    moneyColumns: customers ? [2, 3, 4, 5, 6, 7, 8] : [6, 7, 8],
  });
};

module.exports = { buildReturns, buildReceivables };
