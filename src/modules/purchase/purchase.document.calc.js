/** Typed, ordered document blocks shared by detail PDF, XLSX and CSV. No database access. */
const { formatMoney, normalizePrecision } = require('../../utils/money');
const { terbilang } = require('../../utils/terbilang');
const { termDetail, taxLabelOf } = require('../purchaseOrder/purchaseOrder.pdf');
const { commercialItemsOf } = require('../purchaseOrder/purchaseOrder.cbdPresentation');
const { orderStatusLabelOf } = require('../purchaseOrder/purchaseOrder.constant');
const {
  PR_STATUS_LABEL,
  PROCUREMENT_ROUTE_LABEL,
  PROCUREMENT_STATUS_LABEL,
} = require('../purchaseRequest/purchaseRequest.constant');
const { GR_STATUS_LABEL } = require('../goodsReceipt/goodsReceipt.constant');
const { BILL_STATUS_LABEL } = require('../purchaseBill/purchaseBill.constant');
const { PAYMENT_REQUEST_STATUS_LABEL } = require('../purchasePayment/paymentRequest.constant');
const { PAYMENT_STATUS_LABEL } = require('../purchasePayment/purchasePayment.constant');
const { receiptQuantities } = require('../goodsReceipt/goodsReceipt.quantities');
const { taxRowsOf } = require('./purchase.taxDisplay');
const { expenseAmounts } = require('../purchaseBill/purchaseBill.expense.presentation');

const idOf = (value) => String(value?._id || value?.id || value || '');
const nameOf = (item) => item.description || item.product?.name || '-';
const filesOf = (files) =>
  (files || [])
    .map((file) => file?.fileName || file?.name || (typeof file === 'string' ? file : ''))
    .filter(Boolean)
    .join(', ');
const money = (value) => ({ value: Number(value || 0), type: 'money' });
const date = (value) => ({ value: value || '', type: 'date' });
const text = (value, sub) => ({ value: value ?? '', sub });
const field = (label, value, sub) => ({ label, ...(value && typeof value === 'object' ? value : text(value)), sub });
const col = (label, span, type = 'text') => ({ label, span, type });
const strip = (...cells) => ({ type: 'strip', cells });
const panels = (...parts) => ({ type: 'panels', panels: parts });
const panel = (caption, title, rows = []) => ({ caption, title, rows });
const note = (content, title) => ({ type: 'note', text: content, title });
const totals = (rows, band, left = []) => ({ type: 'totals', rows, band, left });
const table = (columns, rows, foot = [], title) => ({ type: 'table', columns, rows, foot, title });
const itemCols = [
  col('NO', 1),
  col('BARANG ATAU JASA', 11),
  col('QTY', 2, 'quantity'),
  col('SATUAN', 2),
  col('HARGA SATUAN', 4, 'money'),
  col('JUMLAH', 4, 'money'),
];
const paymentCols = [
  col('NO', 1),
  col('KONTAK', 5),
  col('NO. REKENING', 4),
  col('BIAYA / KEPERLUAN', 6),
  col('FAKTUR / PESANAN', 4),
  col('NOMINAL', 4, 'money'),
];
const itemRows = (items) =>
  items.map((item, index) => [
    index + 1,
    text(nameOf(item), item.specification),
    item.quantity,
    item.unit?.name || '-',
    item.unitPrice,
    item.amount ?? Number(item.quantity || 0) * Number(item.unitPrice || 0),
  ]);
const vendorPanel = (vendor = {}) =>
  panel('VENDOR', vendor.name || vendor.companyName || vendor.displayName, [
    ['PIC', vendor.pic],
    ['Email', vendor.email],
    ['Telepon', vendor.phone],
    ['NPWP', vendor.npwp],
    ['Rekening', vendor.bank],
  ]);

const taxTotals = (doc, precision, taxRates = []) => {
  if (doc.type === 'biaya') {
    const expenseTaxes = new Map();
    (doc.items || []).forEach((item) => {
      [
        [item.tax?.name || 'PPN', item.taxAmount],
        [item.expenseWithholdingTax?.name || 'Pajak tambahan', -Number(item.expenseWithholdingAmount || 0)],
      ].forEach(([label, value]) => {
        if (value) expenseTaxes.set(label, (expenseTaxes.get(label) || 0) + Number(value));
      });
    });
    if (expenseTaxes.size) return [...expenseTaxes.entries()];
  }
  const rows = taxRowsOf(doc.items, (value) => formatMoney(value, precision), { raw: true });
  if (rows.length) return rows;
  return doc.taxAmount ? [[taxLabelOf(taxRates), doc.taxAmount]] : [];
};
const dppLabel = (doc) =>
  (doc.items || []).some((item) =>
    (item.taxDetails || []).some((detail) => Number(detail.dppNumerator || 1) !== Number(detail.dppDenominator || 1))
  )
    ? 'Nilai setelah diskon'
    : 'DPP';
const amountRows = (doc, precision, taxRates) => [
  ...(doc.discountAmount > 0
    ? [
        ['Subtotal', money(doc.subtotal)],
        ['Diskon', money(-doc.discountAmount)],
      ]
    : []),
  [dppLabel(doc), money(Number(doc.subtotal || 0) - Number(doc.discountAmount || 0))],
  ...taxTotals(doc, precision, taxRates).map(([label, value]) => [label, money(value)]),
  ...(doc.freightAmount > 0 ? [['Ongkos kirim', money(doc.freightAmount)]] : []),
];

const requestBlocks = (data) => {
  const { request: d, requester, verifiedBy, deliveryWarehouse } = data;
  return {
    title: 'FORMULIR PERMINTAAN PEMBELIAN BARANG / JASA',
    sheet: 'Permintaan Pembelian',
    doc: d,
    status: PR_STATUS_LABEL[d.status],
    blocks: [
      strip(
        field('TANGGAL PERMINTAAN', date(d.transactionDate)),
        field('DIBUTUHKAN PADA', date(d.requiredDate)),
        field('JALUR PENGADAAN', PROCUREMENT_ROUTE_LABEL[d.procurement?.route] || 'Belum dipilih'),
        field('INTERNAL OFFICE MEMO', d.iom?.number || 'Tidak ada', d.iom?.date && date(d.iom.date))
      ),
      panels(
        panel('PEMINTA', requester?.name, [
          ['Jabatan', requester?.title],
          ['Gudang tujuan', [deliveryWarehouse?.code, deliveryWarehouse?.name].filter(Boolean).join(' · ')],
          ['Lampiran memo', filesOf(d.iom?.attachments)],
        ]),
        panel('KEPERLUAN', d.purpose, [['Catatan', d.memo]])
      ),
      table(
        [col('NO', 1), col('BARANG ATAU JASA', 13), col('JENIS', 4), col('QTY', 3, 'quantity'), col('SATUAN', 3)],
        (d.items || []).map((item, i) => [
          i + 1,
          text(nameOf(item), item.specification),
          item.kind === 'SERVICE' ? 'Jasa' : 'Barang',
          item.quantity,
          item.unit?.name || '-',
        ]),
        [['', `${(d.items || []).length} item diminta`, '', '', '']]
      ),
      note('Harga belum ditentukan pada tahap permintaan. Nilainya mengikuti penawaran vendor saat pengadaan.'),
      ...(d.returnNote ? [note(d.returnNote, 'DIKEMBALIKAN')] : []),
      ...(d.cancelReason ? [note(d.cancelReason, 'DIBATALKAN')] : []),
      ...(filesOf(d.attachments) ? [note(filesOf(d.attachments), 'LAMPIRAN')] : []),
    ],
    signatures: data.signatures || [
      { caption: 'Diajukan oleh', name: requester?.name, title: requester?.title },
      { caption: 'Diverifikasi oleh', name: verifiedBy?.name, title: verifiedBy?.title },
    ],
  };
};

const orderBlocks = (data) => {
  const { order: d, precision, shipTo, requestNumber, prices = true } = data;
  const items = commercialItemsOf(d, precision);
  const kind = d.isService ? 'SPK' : 'PO';
  const snapshot = d.termSnapshot || {};
  const rows = itemRows(items);
  const termRows = [
    `Cantumkan nomor ${kind} pada surat jalan dan faktur.`,
    d.isService
      ? 'Pekerjaan diselesaikan paling lambat pada tanggal target selesai di atas.'
      : 'Barang dikirim ke gudang tujuan di atas, paling lambat tanggal perkiraan tiba.',
    d.isService
      ? 'Pekerjaan yang tidak sesuai lingkup akan diperbaiki tanpa biaya tambahan.'
      : 'Barang yang tidak sesuai spesifikasi akan dikembalikan.',
    `Faktur pajak atas nama dan NPWP ${data.company?.name || 'Perusahaan'}.`,
  ];
  const retention = d.retention || {};
  const duration =
    retention.maintenanceDuration ??
    retention.maintenanceMonths ??
    snapshot.maintenanceDuration ??
    snapshot.maintenanceMonths;
  const durationUnit = { day: 'hari', month: 'bulan', year: 'tahun' }[
    retention.maintenanceUnit || snapshot.maintenanceUnit || 'month'
  ];
  const retentionAmount =
    retention.totalAmount ?? items.reduce((sum, item) => sum + Number(item.schedule?.retentionAmount || 0), 0);
  return {
    title: d.isService ? 'SURAT PERINTAH KERJA' : 'PURCHASE ORDER',
    sheet: d.isService ? 'Surat Perintah Kerja' : 'Purchase Order',
    doc: d,
    status: orderStatusLabelOf(d.status, d.isService),
    blocks: [
      strip(
        field(`TANGGAL ${kind}`, date(d.transactionDate)),
        field(d.isService ? 'TARGET SELESAI' : 'PERKIRAAN TIBA', date(d.expectedDate)),
        field('TERMIN BAYAR', snapshot.name, termDetail(snapshot)),
        field('NO. PERMINTAAN', requestNumber)
      ),
      panels(
        vendorPanel(data.vendor),
        d.isService
          ? panel('PEKERJAAN', `${items.length} lingkup pekerjaan`, [
              ['Target selesai', date(d.expectedDate)],
              ['Termin', snapshot.name],
            ])
          : panel('KIRIM KE', shipTo?.name || d.deliveryAddress, [
              ['Kode gudang', shipTo?.code],
              ['Alamat', shipTo?.address || d.deliveryAddress],
              ['Kota', shipTo?.city],
              ['PIC gudang', shipTo?.pic],
              ['Telepon', shipTo?.phone],
            ])
      ),
      table(
        prices ? itemCols : [col('NO', 1), col('BARANG ATAU JASA', 17), col('QTY', 3, 'quantity'), col('SATUAN', 3)],
        prices ? rows : rows.map((row) => row.slice(0, 4))
      ),
      totals(
        prices
          ? [
              ...amountRows(d, precision, data.taxRates),
              ...(d.advanceAmount > 0 ? [['Uang muka (DP)', money(d.advanceAmount)]] : []),
              ...(snapshot.hasRetention ? [['Total retensi', money(retentionAmount)]] : []),
              ...(snapshot.hasRetention && duration != null ? [['Masa pemeliharaan', `${duration} ${durationUnit}`]] : []),
            ]
          : [],
        prices ? [`Total ${kind}`, money(d.total)] : null,
        [
          ...(prices ? [['TERBILANG', terbilang(Math.round(d.total || 0))]] : []),
          ['KETENTUAN', termRows.map((line, i) => `${i + 1}. ${line}`).join('\n')],
        ]
      ),
      ...(d.isPriceIncludeTax && prices ? [note('Harga penawaran sudah termasuk pajak.')] : []),
      ...(d.memo ? [note(d.memo, 'CATATAN')] : []),
    ],
    signatures: data.signatures || [],
  };
};

const receiptBlocks = (data) => {
  const { receipt: d, orderLines = {} } = data;
  const service = d.kind === 'SERVICE';
  const items = d.items || [];
  return {
    title: service ? 'BERITA ACARA PEMERIKSAAN PEKERJAAN' : 'FORMULIR PENERIMAAN BARANG',
    sheet: service ? 'Penerimaan Jasa' : 'Penerimaan Barang',
    doc: d,
    status: GR_STATUS_LABEL[d.status],
    blocks: [
      strip(
        field(service ? 'TANGGAL BAPP' : 'TANGGAL TERIMA', date(d.transactionDate)),
        field(service ? 'NO. BAPP VENDOR' : 'NO. SURAT JALAN', d.deliveryNote),
        field('DARI PESANAN', data.orderNumber),
        field('DICATAT OLEH', data.createdBy?.name)
      ),
      panels(
        vendorPanel(data.vendor),
        panel(service ? 'PEMERIKSAAN' : 'PENERIMAAN', `${items.length} ${service ? 'lingkup pekerjaan' : 'baris barang'}`, [
          ['Dicatat oleh', data.createdBy?.name],
          ['Gudang', d.warehouse?.name],
          ['Berkas', (data.files || []).join(', ')],
          ['Persetujuan', (data.approvals || []).map((a) => `${a.name} (${a.approved ? 'sudah' : 'menunggu'})`).join(', ')],
        ])
      ),
      service
        ? table(
            [col('NO', 1), col('LINGKUP PEKERJAAN', 14), col('NILAI', 5, 'money'), col('STATUS', 4)],
            items.map((item, i) => [
              i + 1,
              nameOf(item),
              item.accrualAmount ||
                Number(item.receivedQty || 0) * Number(orderLines[idOf(item.purchaseOrderItem)]?.unitPrice || 0),
              item.receivedQty > 0 ? 'Diterima' : 'Ditolak',
            ])
          )
        : table(
            [
              col('NO', 1),
              col('BARANG', 10),
              col('SATUAN', 3),
              col('DIPESAN', 4, 'quantity'),
              col('DITERIMA', 4, 'quantity'),
              col('DITOLAK', 2, 'quantity'),
            ],
            items.map((item, i) => [
              i + 1,
              nameOf(item),
              item.unit?.name || orderLines[idOf(item.purchaseOrderItem)]?.unit?.name || 'Tanpa satuan',
              orderLines[idOf(item.purchaseOrderItem)]?.quantity ?? '',
              item.receivedQty,
              item.rejectedQty || 0,
            ]),
            receiptQuantities(items, orderLines).map((group) => [
              '',
              'Total',
              group.unit,
              group.ordered,
              group.received,
              group.rejected,
            ])
          ),
      ...(service ? [totals([], ['Nilai pekerjaan diterima', money(d.amount)])] : []),
      ...(items.some((item) => item.rejectedQty > 0)
        ? [note('Qty ditolak tidak dihitung sebagai diterima; sisa pesanan tetap terbuka.')]
        : []),
      ...(d.memo ? [note(d.memo, 'CATATAN')] : []),
    ],
    signatures: data.signatures || [],
  };
};

const billBlocks = (data) => {
  const { bill: d, precision, docNumbers = {} } = data;
  const billed = Number(d.finalAmount || 0) - Number(d.returnedAmount || 0) - Number(d.creditAppliedAmount || 0);
  return {
    title: d.type === 'biaya' ? 'BIAYA' : 'FAKTUR PEMBELIAN',
    sheet: 'Faktur Pembelian',
    doc: d,
    status: data.display?.label || BILL_STATUS_LABEL[d.status],
    blocks: [
      strip(
        field('TANGGAL FAKTUR', date(d.transactionDate)),
        field('JATUH TEMPO', date(d.dueDate)),
        field('NO. INVOICE VENDOR', d.vendorInvoiceNumber),
        field('NO. PESANAN', (data.orderNumbers || []).join(', ') || 'Tanpa PO')
      ),
      panels(
        vendorPanel(data.vendor),
        panel('DASAR TAGIHAN', `${(d.items || []).length} baris difaktur`, [
          ['Dari penerimaan', (data.receiptNumbers || []).join(', ')],
          ['Dari pesanan', (data.orderNumbers || []).join(', ')],
          ['Termin bayar', [d.termSnapshot?.name, termDetail(d.termSnapshot)].filter(Boolean).join(' · ')],
          ['No. faktur pajak', d.taxInvoiceNumber],
          ['Berkas', (data.files || []).join(', ')],
        ])
      ),
      table(
        itemCols,
        (d.items || []).map((item, i) => [
          i + 1,
          text(
            nameOf(item),
            [item.specification, docNumbers[idOf(item.goodsReceipt || item.purchaseOrder)]].filter(Boolean).join(' · ')
          ),
          item.quantity,
          item.unit?.name || '-',
          item.unitPrice,
          Number(item.quantity || 0) * Number(item.unitPrice || 0),
        ])
      ),
      totals(
        [
          ...amountRows(d, precision, data.taxRates),
          ...(d.retentionAmount > 0 ? [['Retensi ditahan', money(-d.retentionAmount)]] : []),
          ...(d.withholdingAmount > 0 && !(d.items || []).some((item) => item.expenseWithholdingAmount > 0)
            ? [['PPh dipotong', money(-d.withholdingAmount)]]
            : []),
          ...(d.returnedAmount > 0 ? [['Potongan retur', money(-d.returnedAmount)]] : []),
          ...(d.creditAppliedAmount > 0 ? [['Potongan uang muka / kredit', money(-d.creditAppliedAmount)]] : []),
          ['Nilai tagihan', money(billed)],
          ...(d.paidAmount > 0 ? [['Sudah dibayar', money(-d.paidAmount)]] : []),
        ],
        ['Sisa hutang', money(data.remaining)],
        [['TERBILANG NILAI TAGIHAN', terbilang(Math.round(billed))]]
      ),
      table(
        [col('PAYMENT REQUEST', 10), col('STATUS', 8), col('JUMLAH', 6, 'money')],
        (data.paymentRequests || []).map((r) => [r.transactionNumber, r.statusLabel, r.amount]),
        [],
        'PEMBAYARAN'
      ),
      ...(d.memo ? [note(d.memo, 'CATATAN')] : []),
    ],
    signatures: [
      { caption: 'Dicatat oleh', name: data.createdBy?.name, title: data.createdBy?.title, at: d.createdAt },
      { caption: 'Diperiksa oleh', name: data.verifiedBy?.name, title: data.verifiedBy?.title, at: d.verifiedAt },
    ],
  };
};

/** Recipient rows cover settlement, advance and customer refund documents. */
const paymentRequestRows = (data) => {
  const { request: d, vendor = {}, vendorBankAccounts = [], itemRefs = [] } = data;
  const vendorRow = (id) => vendorBankAccounts.find((row) => idOf(row.vendor) === idOf(id)) || {};
  if (d.kind === 'SALE_RETURN_REFUND' || d.kind === 'DP') {
    const refund = d.kind === 'SALE_RETURN_REFUND';
    const bank = refund
      ? d.recipientBank
      : (vendorRow(d.vendor).bankAccounts || vendorBankAccounts[0]?.bankAccounts || [])[0];
    return [
      [
        1,
        vendor.companyName || vendor.displayName,
        text(bank?.accountNumber, bank?.bankName),
        refund ? 'Refund kredit pelanggan' : 'Uang muka',
        refund ? d.saleReturnRef?.transactionNumber : data.purchaseOrderRef?.transactionNumber,
        d.amount,
      ],
    ];
  }
  return (d.items || []).map((item, i) => {
    const ref = itemRefs[i] || {};
    const row = vendorRow(ref.vendor || item.vendor);
    const bank = row.bankAccounts?.[0];
    const bill = ref.bill || {};
    return [
      i + 1,
      row.vendorName || vendor.companyName || vendor.displayName,
      text(bank?.accountNumber, bank?.bankName),
      ref.sourceStage === 'ADVANCE' ? 'Faktur uang muka' : 'Pelunasan faktur',
      [
        bill.transactionNumber || bill.vendorInvoiceNumber,
        ...(ref.purchaseOrderRefs || []).map((order) => order.transactionNumber),
      ]
        .filter(Boolean)
        .join(' · '),
      item.amount,
    ];
  });
};

const paymentRequestBlocks = (data) => {
  const { request: d } = data;
  const account = d.funding?.account;
  const transfers = d.fundingTransferRefs || [];
  const transferAmount = transfers.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const balance = d.fundingBalanceAtSubmit ?? d.funding?.balance;
  return {
    title: 'PAYMENT REQUEST',
    sheet: 'Payment Request',
    orientation: 'landscape',
    doc: d,
    status: PAYMENT_REQUEST_STATUS_LABEL[d.status],
    blocks: [
      strip(
        field(
          'JENIS PEMBAYARAN',
          { DP: 'Uang muka', SETTLEMENT: 'Pelunasan faktur', SALE_RETURN_REFUND: 'Refund kredit pelanggan' }[d.kind]
        ),
        field('TANGGAL PENGAJUAN', date(d.transactionDate)),
        field('JADWAL BAYAR', date(d.paymentSchedule)),
        field('SUMBER PEMBAYARAN', account && `${account.accountNumber} · ${account.name}`)
      ),
      table(paymentCols, paymentRequestRows(data), [], 'RINCIAN PEMBAYARAN'),
      ...(d.memo ? [note(d.memo, 'CATATAN')] : []),
      ...(data.files?.length ? [note(data.files.join(', '), 'LAMPIRAN')] : []),
      { type: 'pageBreak' },
      totals([], ['TOTAL PEMBAYARAN', money(d.amount)]),
      ...(transfers.length
        ? [
            table(
              [
                col('REKENING ASAL', 7),
                col('JURNAL', 7),
                col('DANA MASUK', 5, 'money'),
                col('SALDO SAAT PENGAJUAN', 5, 'money'),
              ],
              transfers.map((row) => [
                row.sourceAccountNumber
                  ? `${row.sourceAccountNumber} · ${row.sourceAccountName || ''}`
                  : row.sourceAccount || 'Transfer',
                row.transactionNumber || idOf(row.journal),
                row.amount,
                row.sourceBalanceAtSubmit ?? '',
              ]),
              [['Total dana masuk', '', transferAmount, '']],
              'ACCOUNT IN · PEMINDAHBUKUAN'
            ),
          ]
        : []),
      totals(
        [
          ['Rekening sumber', account && `${account.accountNumber} · ${account.name}`],
          [
            d.fundingBalanceAtSubmit != null ? 'Saldo saat pengajuan' : 'Saldo saat dicetak',
            balance == null ? 'Tidak tersedia' : money(balance),
          ],
          ...(transfers.length && d.fundingBalanceAtSubmit != null
            ? [['Estimasi saldo sebelum transfer terkait', money(balance - transferAmount)]]
            : []),
          ['Proyeksi saldo setelah pembayaran', balance == null ? 'Tidak tersedia' : money(balance - Number(d.amount || 0))],
        ],
        null
      ),
    ],
    signatures: data.signatures || [],
  };
};

const voucherBlocks = (data) => {
  const { payment: d, vendor = {}, destinationAccount, vendorBankAccounts = [] } = data;
  const bank = vendorBankAccounts[0] || {};
  return {
    title: 'PAYMENT VOUCHER',
    sheet: 'Payment Voucher',
    orientation: 'landscape',
    doc: d,
    status: PAYMENT_STATUS_LABEL[d.status],
    blocks: [
      strip(
        field('TANGGAL VOUCHER', date(d.transactionDate)),
        field(
          d.status === 'PAID' ? 'TANGGAL DIBAYAR' : 'JADWAL BAYAR',
          date(d.status === 'PAID' ? d.paidAt : d.paymentSchedule)
        ),
        field('VENDOR', vendor.companyName || vendor.displayName),
        field('PAYMENT REQUEST', (d.paymentRequestNumbers || []).join(', '))
      ),
      table(
        paymentCols,
        (data.rows || []).map((row, i) => [
          i + 1,
          vendor.companyName || vendor.displayName,
          text(bank.accountNumber, bank.bankName),
          row.description,
          row.vendorInvoiceNumber,
          row.amount,
        ]),
        [],
        'RINCIAN PEMBAYARAN'
      ),
      { type: 'pageBreak' },
      totals(
        [
          ['Transfer penerima', money(d.totalAmount)],
          ['Biaya admin bank', money(d.adminFee)],
        ],
        ['TOTAL KELUAR REKENING', money(Number(d.totalAmount || 0) + Number(d.adminFee || 0))]
      ),
      panels(
        panel(
          'INFORMASI TRANSFER',
          destinationAccount && `${destinationAccount.accountNumber} · ${destinationAccount.name}`,
          [
            ['Rekening tujuan', [bank.bankName, bank.accountNumber, bank.accountHolder].filter(Boolean).join(' · ')],
            ['Referensi', d.referenceNumber],
            ['Metode', d.paymentMethod?.name],
            ['Tanggal transfer', date(d.paidAt)],
            ['Jurnal kas keluar', data.journalRef?.transactionNumber],
            ['Bukti bayar', (data.proofFiles || []).join(', ')],
            ['Catatan', d.memo],
          ]
        )
      ),
    ],
    signatures: data.signatures || [],
  };
};

const procurementBlocks = (data) => {
  const { request: d, procurementView: view = {} } = data;
  const proc = d.procurement || {};
  const quoteTotals = new Map((view.quotes || []).map((quote) => [idOf(quote), quote]));
  const blocks = [
    strip(
      field('NO. PERMINTAAN', d.transactionNumber),
      field('TANGGAL', date(d.transactionDate)),
      field('JALUR', PROCUREMENT_ROUTE_LABEL[proc.route] || 'Belum dipilih'),
      field('DEPARTEMEN', data.departmentName)
    ),
    panels(
      panel('KEPERLUAN', d.purpose, [
        ['Alasan pemilihan', proc.route === 'SINGLE' ? proc.singleReason : proc.reason],
        ['Catatan', d.memo],
      ]),
      panel('HASIL PENGADAAN', proc.winner?.companyName || proc.winner?.displayName || 'Belum ada vendor terpilih', [
        ['Nilai pengadaan', money(view.estimatedValue)],
        ['Jumlah penawaran', (proc.quotes || []).length],
        ['Alasan negosiasi', proc.negotiationNote],
        ['Berkas negosiasi', filesOf(proc.negotiationAttachments)],
      ])
    ),
  ];
  (proc.quotes || []).forEach((quote) => {
    const total = quoteTotals.get(idOf(quote)) || {};
    const vendor = quote.vendor || {};
    const winner = idOf(proc.winner) === idOf(quote.vendor);
    blocks.push(
      panels(
        panel(winner ? 'VENDOR TERPILIH' : 'PENAWARAN VENDOR', vendor.companyName || vendor.displayName, [
          ['Nomor penawaran', quote.quotationNumber],
          ['Berlaku sampai', date(quote.validUntil)],
          ['Waktu penyerahan', quote.leadDays == null ? '' : `${quote.leadDays} hari`],
          ['Termin bayar', [quote.termSnapshot?.name, termDetail(quote.termSnapshot)].filter(Boolean).join(' · ')],
          ['Garansi', quote.warranty],
          ['Catatan vendor', quote.description],
          ['Lampiran', filesOf(quote.attachments)],
        ])
      )
    );
    const rows = (d.items || []).flatMap((item, i) => {
      const line = (quote.lines || []).find((candidate) => idOf(candidate.requestItem) === idOf(item));
      if (!line) return [];
      const price = line.finalPrice ?? line.unitPrice;
      return [
        [
          i + 1,
          text(nameOf(item), line.specification || item.specification),
          item.quantity,
          item.unit?.name || '-',
          price,
          line.tax?.rate == null ? '-' : `${line.tax.rate}%`,
          Number(price || 0) * Number(item.quantity || 0),
        ],
      ];
    });
    blocks.push(
      table(
        [
          col('NO', 1),
          col('BARANG ATAU JASA', 8),
          col('QTY', 2, 'quantity'),
          col('SATUAN', 2),
          col('HARGA SATUAN', 4, 'money'),
          col('PAJAK', 3),
          col('JUMLAH', 4, 'money'),
        ],
        rows
      )
    );
    blocks.push(
      totals(
        [
          ['Subtotal', money(total.subtotal)],
          ...(total.discountAmount > 0 ? [['Diskon', money(-total.discountAmount)]] : []),
          ...(total.taxAmount ? [['Pajak', money(total.taxAmount)]] : []),
          ...(total.shippingAmount ? [['Ongkos kirim', money(total.shippingAmount)]] : []),
        ],
        ['Total penawaran', money(total.total)]
      )
    );
    if (quote.scores)
      blocks.push(
        note(
          Object.entries(quote.scores)
            .map(([key, value]) => `${key}: ${value ?? '-'}`)
            .join(' · '),
          'PENILAIAN'
        )
      );
  });
  blocks.push(
    note('Nilai penawaran dihitung dari harga barang/jasa, diskon, pajak, dan ongkos kirim sesuai data pengadaan.')
  );
  return {
    title: 'DOKUMEN PENGADAAN',
    sheet: 'Pengadaan',
    doc: { ...d, transactionNumber: view.biddingNumber || d.transactionNumber },
    status: PROCUREMENT_STATUS_LABEL[proc.status],
    blocks,
    signatures: data.signatures || [],
  };
};

/** Expense detail follows the same blocks as the prototype, including unposted submissions. */
const expenseBlocks = (data) => {
  const { expense: d, precision } = data;
  const amounts = expenseAmounts(d);
  const taxMap = new Map();
  amounts.lines.forEach((line) => {
    [
      [line.tax?.name || 'PPN', line.add],
      [line.expenseWithholdingTax?.name || d.withholdingTaxCode || 'PPh', -line.deduct],
    ].forEach(([label, amount]) => {
      if (amount) taxMap.set(label, (taxMap.get(label) || 0) + amount);
    });
  });
  const taxes = [...taxMap.entries()];
  if (!taxes.some(([, value]) => value < 0) && amounts.deduct)
    taxes.push([d.withholdingTaxCode || 'PPh dipotong', -amounts.deduct]);
  const taxDescription = (line) =>
    [
      line.add ? `${line.tax?.name || 'PPN'} +Rp ${formatMoney(line.add, precision)}` : '',
      line.deduct
        ? `${line.expenseWithholdingTax?.name || d.withholdingTaxCode || 'PPh'} -Rp ${formatMoney(line.deduct, precision)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n') || 'Tanpa pajak';
  const attachmentKind = new Map((d.attachmentKinds || []).map((entry) => [idOf(entry.media), entry.kind]));
  const files = (kind) =>
    filesOf((d.attachments || []).filter((file) => (attachmentKind.get(idOf(file)) === 'TAX_INVOICE') === (kind === 'tax')));
  const accountLabel = (account) =>
    account ? [account.accountNumber, account.name].filter(Boolean).join(' · ') || 'Belum ditetapkan' : 'Belum ditetapkan';
  return {
    title: 'PENGAJUAN BIAYA',
    sheet: 'Biaya',
    doc: { ...d, status: d.expenseStage === 'CANCELLED' ? 'CANCELLED' : d.status },
    status: d.statusLabel || d.expenseStage || d.status,
    blocks: [
      strip(
        field('TANGGAL TAGIHAN', date(d.transactionDate)),
        field('NO. TAGIHAN', d.vendorInvoiceNumber || '-'),
        d.paidDirect
          ? field('DIBAYAR', date(d.paidDirect.date), d.paidDirect.source)
          : field('JATUH TEMPO', date(d.dueDate)),
        field('STATUS', d.statusLabel || d.expenseStage || d.status)
      ),
      panels(
        panel('PENERIMA', d.vendor?.companyName || d.vendor?.displayName || d.vendor?.name, [
          [
            'Rekening',
            (d.vendor?.bankAccounts || [])
              .map((bank) => [bank.bankName, bank.accountNumber, bank.accountHolder].filter(Boolean).join(' · '))
              .join('\n'),
          ],
          ['NPWP', d.vendor?.npwp],
          ['Bukti', files('proof')],
        ]),
        panel('KEPERLUAN', d.memo || `${amounts.lines.length} baris tagihan`, [
          ['Departemen', d.department?.name],
          ['No. faktur pajak', d.taxInvoiceNumber],
          ['Berkas faktur pajak', files('tax')],
          ['Tag', d.exportTags],
        ])
      ),
      table(
        [
          col('NO', 1),
          col('NAMA BIAYA / KETERANGAN', 6),
          col('AKUN BEBAN', 5),
          col('DPP', 4, 'money'),
          col('PAJAK', 4),
          col('JUMLAH', 4, 'money'),
        ],
        amounts.lines.map((line, i) => [
          i + 1,
          text(line.name, line.description !== line.name ? line.description : ''),
          accountLabel(line.account),
          line.dpp,
          taxDescription(line),
          line.gross,
        ])
      ),
      totals(
        [
          ['Nilai sebelum pajak', money(amounts.dpp)],
          ...taxes.filter(([, value]) => value > 0).map(([label, value]) => [label, money(value)]),
          ['Jumlah tagihan', money(amounts.gross)],
          ...taxes.filter(([, value]) => value < 0).map(([label, value]) => [label, money(value)]),
        ],
        ['Total pembayaran', money(amounts.net)],
        [['TERBILANG', terbilang(Math.round(amounts.net))]]
      ),
      ...(d.expenseStage && d.expenseStage !== 'POSTED' && d.expenseStage !== 'CANCELLED'
        ? [note('Nilai pengajuan sesuai dokumen. Biaya belum dibukukan.')]
        : []),
      ...(d.expenseReturnNote ? [note(d.expenseReturnNote, 'CATATAN VERIFIKASI')] : []),
    ],
    signatures: data.signatures || [],
  };
};

/** Build a complete document without flattening its typed money, dates, quantities or bank account text. */
const buildPurchaseDocument = (kind, data, exportedAt = new Date()) => {
  const precision = normalizePrecision(data.precision);
  const builders = {
    requests: requestBlocks,
    expenses: expenseBlocks,
    procurement: procurementBlocks,
    orders: orderBlocks,
    receipts: receiptBlocks,
    bills: billBlocks,
    payments: paymentRequestBlocks,
    vouchers: voucherBlocks,
  };
  const model = builders[kind]({ ...data, precision });
  return {
    ...model,
    kind,
    precision,
    company: data.company || {},
    number: model.doc.transactionNumber,
    exportedAt,
    blocks: [...model.blocks, ...(model.signatures.length ? [{ type: 'signatures', columns: model.signatures }] : [])],
  };
};

module.exports = { buildPurchaseDocument, paymentRequestRows, money, date };
