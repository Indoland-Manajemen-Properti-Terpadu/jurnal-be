const moment = require('moment-timezone');
const { roundMoney, roundAll, formatMoney, normalizePrecision } = require('../../utils/money');
const { PROCUREMENT_ROUTE_LABEL, PR_STATUS_LABEL } = require('../purchaseRequest/purchaseRequest.constant');
const { PAYMENT_REQUEST_STATUS_LABEL, PAYMENT_REQUEST_KIND_LABEL } = require('../purchasePayment/paymentRequest.constant');
const { PAYMENT_STATUS_LABEL } = require('../purchasePayment/purchasePayment.constant');
const { receiptQuantityFields } = require('../goodsReceipt/goodsReceipt.quantities');

const idOf = (value) => String(value?._id || value?.id || value || '');
const nameOf = (value) => value?.displayName || value?.companyName || value?.name || '';
const dateOf = (value) => (value && moment(value).isValid() ? moment(value).tz('Asia/Jakarta').format('YYYY-MM-DD') : '');
const dateLabel = (value) =>
  value
    ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(
        new Date(value)
      )
    : '-';
const sum = (rows, get) => rows.reduce((total, row) => total + Number(get(row) || 0), 0);

const TITLES = {
  requests: 'Permintaan Pembelian',
  orders: 'Pesanan Pembelian',
  receipts: 'Penerimaan Barang dan Jasa',
  bills: 'Tagihan Vendor',
  payments: 'Pembayaran Pembelian',
  expenses: 'Biaya',
  returns: 'Retur Pembelian',
  vouchers: 'Payment Voucher',
};

/** Only the part of a PV belonging to this PR counts, even when the PV pays several PRs. */
const voucherAmountOf = (request, voucher) => {
  const lines = (voucher.items || []).filter((item) => idOf(item.paymentRequest) === idOf(request));
  if (lines.length) return sum(lines, (item) => item.amount);
  const held = (request.items || []).filter((item) => idOf(item.voucher) === idOf(voucher));
  if (held.length) return sum(held, (item) => item.amount);
  if ((voucher.items || []).some((item) => item.paymentRequest)) return 0;
  const requestIds = [...new Set((voucher.paymentRequests || []).map(idOf))];
  if (requestIds.length > 1) return 0;
  return Number(voucher.totalAmount || 0);
};

const paymentAmounts = (request, vouchers) => {
  const amount = Number(request.amount || 0);
  let paid = sum(
    vouchers.filter((voucher) => voucher.status === 'PAID'),
    (voucher) => voucherAmountOf(request, voucher)
  );
  if (
    !vouchers.length &&
    request.status === 'PAID' &&
    !request.paymentVoucher &&
    !(request.paymentVouchers || []).length &&
    !(request.items || []).some((item) => item.voucher)
  )
    paid = amount;
  const rejected = request.status === 'REJECTED' ? amount : 0;
  const cancelled = request.status === 'CANCELLED' ? amount : 0;
  return { requested: amount, paid, unpaid: Math.max(0, amount - paid - rejected - cancelled), rejected, cancelled };
};

const column = (label, width, get, type = 'text') => ({ label, width, get, type });
const columnsOf = (kind, prices, precision, vouchersByRequest) => {
  const common = [
    column('NOMOR', 24, (d) => d.transactionNumber),
    column('TANGGAL', 13, (d) => dateOf(d.transactionDate), 'date'),
  ];
  const status = column('STATUS', 24, (d) => d.displayStatusLabel || d.statusLabel || d.status);
  const vendor = column('VENDOR', 34, (d) => nameOf(d.vendor));
  switch (kind) {
    case 'expenses':
      return [
        column('NO. BIAYA', 25, (d) => d.transactionNumber),
        column('TANGGAL', 16, (d) => dateOf(d.transactionDate), 'date'),
        column('PENERIMA', 29, (d) => nameOf(d.vendor) || '-'),
        column('NAMA BIAYA', 32, (d) => d.expenseNames),
        column('TAG', 18, (d) => d.exportTags),
        column('NILAI TAGIHAN', 22, (d) => d.amounts.gross, 'money'),
        column('SISA DIBAYAR', 22, (d) => d.amounts.remaining, 'money'),
        column('JATUH TEMPO', 16, (d) => (d.paidDirect ? '' : dateOf(d.dueDate)), 'date'),
        status,
      ];
    case 'requests':
      return [
        ...common,
        column('PEMINTA', 34, (d) => nameOf(d.requesterInfo) || nameOf(d.requester)),
        column('KEPERLUAN', 44, (d) => d.purpose),
        column('DIBUTUHKAN', 13, (d) => dateOf(d.requiredDate), 'date'),
        column('JALUR', 16, (d) => PROCUREMENT_ROUTE_LABEL[d.procurement?.route] || 'Belum dipilih'),
        column('STATUS', 24, (d) => d.statusLabel || PR_STATUS_LABEL[d.status] || d.status),
      ];
    case 'orders':
      return [
        ...common,
        vendor,
        column('PERKIRAAN TIBA', 15, (d) => dateOf(d.expectedDate), 'date'),
        column('SYARAT PEMBAYARAN', 34, (d) => d.termSnapshot?.name || nameOf(d.paymentTerm)),
        status,
        ...(prices
          ? [column('NILAI', 19, (d) => d.total, 'money'), column('HUTANG KE VENDOR', 19, (d) => d.payableAmount, 'money')]
          : []),
      ];
    case 'receipts':
      return [
        ...common,
        vendor,
        column('PO / SPK', 24, (d) => d.purchaseOrderRef?.transactionNumber),
        column('SURAT JALAN / BAPP', 24, (d) => d.deliveryNote),
        column(
          'JUMLAH DITERIMA',
          26,
          (d) => d.receivedQuantityLabel || receiptQuantityFields(d.items).receivedQuantityLabel
        ),
        status,
      ];
    case 'bills':
      return [
        ...common,
        column('NO. INVOICE VENDOR', 30, (d) => d.vendorInvoiceNumber),
        vendor,
        column('JATUH TEMPO', 13, (d) => dateOf(d.dueDate), 'date'),
        status,
        column('HUTANG', 19, (d) => d.finalAmount, 'money'),
        column('TERBAYAR', 19, (d) => d.paidAmount, 'money'),
        column('SISA HUTANG', 19, (d) => d.remainingAmount, 'money'),
      ];
    case 'vouchers':
      return [...common, vendor, status, column('JUMLAH', 19, (d) => d.totalAmount, 'money')];
    case 'returns':
      return [
        ...common,
        vendor,
        column('FAKTUR', 24, (d) => d.billRef?.transactionNumber),
        column('ALASAN', 40, (d) => d.reason),
        column('PENYELESAIAN', 20, (d) => d.settlementLabel || d.settlement),
        status,
        column('NILAI RETUR', 19, (d) => d.finalAmount, 'money'),
      ];
    case 'payments':
      return [
        ...common,
        column('PENERIMA', 34, (d) =>
          [
            ...new Set(
              [
                nameOf(d.vendor),
                ...(d.vendors || []).map(nameOf),
                ...(d.vendorTotals || []).map((row) => row.vendorName),
              ].filter(Boolean)
            ),
          ].join(', ')
        ),
        column('JENIS', 24, (d) => PAYMENT_REQUEST_KIND_LABEL[d.kind] || d.kind),
        column('JADWAL BAYAR', 14, (d) => dateOf(d.paymentSchedule), 'date'),
        column('STATUS', 24, (d) => PAYMENT_REQUEST_STATUS_LABEL[d.status] || d.status),
        column('PAYMENT VOUCHER', 50, (d) =>
          (vouchersByRequest.get(idOf(d)) || [])
            .map((v) =>
              [
                v.transactionNumber,
                nameOf(v.vendor) || nameOf(d.vendor),
                PAYMENT_STATUS_LABEL[v.status] || v.status,
                `Rp ${formatMoney(voucherAmountOf(d, v), precision)}`,
              ]
                .filter(Boolean)
                .join(' · ')
            )
            .join('\n')
        ),
        column('JUMLAH', 19, (d) => d.amount, 'money'),
      ];
    default:
      return [];
  }
};

/** One shared, raw-data-first report model for XLSX, CSV and PDF. */
const buildPurchaseList = (
  kind,
  documents,
  { precision, prices = false, vouchersByRequest = new Map(), exportedAt = new Date(), period: selectedPeriod } = {}
) => {
  const digits = normalizePrecision(precision);
  const columns = columnsOf(kind, prices, digits, vouchersByRequest);
  const rawRows = documents.map((doc) => columns.map((c) => c.get(doc) ?? ''));
  const totals = columns.map((c, index) =>
    c.type === 'money'
      ? roundMoney(
          sum(
            kind === 'returns' ? rawRows.filter((row, rowIndex) => documents[rowIndex].status !== 'VOID') : rawRows,
            (row) => row[index]
          ),
          digits
        )
      : ''
  );
  const rows = rawRows.map((row) =>
    row.map((value, index) => (columns[index].type === 'money' ? roundMoney(value, digits) : value))
  );
  let foot = columns.some((c) => c.type === 'money')
    ? [totals.map((v, i) => (i === 0 ? `Total ${documents.length} dokumen` : v))]
    : [];
  let summary;
  if (kind === 'payments') {
    const amounts = documents.map((d) => paymentAmounts(d, vouchersByRequest.get(idOf(d)) || []));
    summary = roundAll(
      Object.fromEntries(
        ['requested', 'paid', 'unpaid', 'rejected', 'cancelled'].map((key) => [key, sum(amounts, (a) => a[key])])
      ),
      digits
    );
    foot = [
      ['Total pengajuan', summary.requested],
      ['Sudah dibayar', summary.paid],
      ['Belum dibayar', summary.unpaid],
      ...(summary.rejected ? [['Pengajuan ditolak', summary.rejected]] : []),
      ...(summary.cancelled ? [['Pengajuan dibatalkan', summary.cancelled]] : []),
    ].map(([label, amount]) =>
      columns.map((c, i) => {
        if (i === 0) return label;
        return c.type === 'money' ? amount : '';
      })
    );
  }
  const dates = documents
    .map((d) => dateOf(d.transactionDate))
    .filter(Boolean)
    .sort();
  const period =
    selectedPeriod?.label ||
    (dates.length ? [...new Set([dates[0], dates[dates.length - 1]])].map(dateLabel).join(' - ') : '-');
  const headline = {
    orders: ['NILAI', 'TOTAL NILAI PESANAN'],
    bills: ['SISA HUTANG', 'TOTAL SISA HUTANG'],
    payments: ['JUMLAH', 'TOTAL PENGAJUAN'],
    expenses: ['SISA DIBAYAR', 'TOTAL SISA DIBAYAR'],
  }[kind];
  const at = headline ? columns.findIndex((c) => c.label === headline[0]) : -1;
  const exportedDate = dateOf(exportedAt);
  return {
    kind,
    title: `DAFTAR ${TITLES[kind].toUpperCase()}`,
    sheet: TITLES[kind],
    precision: digits,
    filename: `${TITLES[kind].replace(/ /g, '-')}-${exportedDate}`,
    exportedAt: exportedDate,
    period,
    columns: columns.map(({ get, ...c }) => c),
    rows,
    foot,
    summary,
    count: documents.length,
    meta: [
      ['JUMLAH DOKUMEN', `${documents.length} dokumen`],
      ['PERIODE DOKUMEN', period],
      ...(at >= 0 ? [[headline[1], `Rp ${formatMoney(totals[at], digits)}`]] : []),
      ['DIEKSPOR PADA', dateLabel(exportedDate)],
    ],
  };
};

module.exports = { buildPurchaseList, voucherAmountOf, paymentAmounts, dateOf, dateLabel, idOf };
