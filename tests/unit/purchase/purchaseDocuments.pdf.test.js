const { buildPurchaseRequestHtml } = require('../../../src/modules/purchaseRequest/purchaseRequest.pdf');
const { buildProcurementHtml } = require('../../../src/modules/purchaseRequest/purchaseRequest.procurement.pdf');
const { buildReceiptHtml } = require('../../../src/modules/goodsReceipt/goodsReceipt.pdf');
const { buildBillHtml } = require('../../../src/modules/purchaseBill/purchaseBill.pdf');
const { buildPaymentRequestHtml } = require('../../../src/modules/purchasePayment/paymentRequest.pdf');
const { buildPaymentVoucherHtml } = require('../../../src/modules/purchasePayment/purchasePayment.pdf');
const { toneOf } = require('../../../src/modules/purchase/purchase.statusTone');
const L = require('../../../src/modules/purchase/purchase.pdfLayout');

const company = { name: 'Demo Site', address: 'Jl. Contoh 1', npwp: '00.000.000.0-000.000' };
const vendor = { name: 'PT Alfa', pic: 'Rina', email: 'rina@alfa.co.id', phone: '021-1', npwp: '01.1', bank: 'BCA 1' };

describe('status badge tone', () => {
  test('in progress is warning, done is success, refused is danger, draft is neutral', () => {
    expect(toneOf('IN_PROCUREMENT')).toBe('warning');
    expect(toneOf('UNPAID')).toBe('warning');
    expect(toneOf('POSTED')).toBe('success');
    expect(toneOf('PAID')).toBe('success');
    expect(toneOf('OVERDUE')).toBe('danger');
    expect(toneOf('VOID')).toBe('danger');
    expect(toneOf('DRAFT')).toBe('neutral');
    expect(toneOf('SOMETHING')).toBe('neutral');
  });
});

describe('purchase request (FPPBJ) PDF', () => {
  test('marks only cancelled or rejected documents as inactive', () => {
    const request = { transactionNumber: 'FPPBJ/2026/12/0042', items: [], status: 'CANCELLED' };
    expect(buildPurchaseRequestHtml({ request })).toContain('class="doc-watermark">DIBATALKAN');
    expect(
      buildPurchaseRequestHtml({ request: { ...request, status: 'IN_PROCUREMENT', procurement: { status: 'REJECTED' } } })
    ).toContain('class="doc-watermark">DITOLAK');
    expect(buildPurchaseRequestHtml({ request: { ...request, status: 'VERIFIED' } })).not.toContain('class="doc-watermark"');
  });

  const request = {
    transactionNumber: 'FPPBJ/2026/11/011',
    transactionDate: '2026-11-02',
    requiredDate: '2026-12-20',
    status: 'IN_PROCUREMENT',
    purpose: 'ATK <lantai 1>',
    iom: {},
    procurement: { route: 'SINGLE', singleReason: 'Vendor langganan' },
    items: [
      { description: 'Kertas A4', kind: 'GOODS', quantity: 50, unit: { name: 'rim' } },
      { description: 'Servis AC', kind: 'SERVICE', quantity: 1 },
    ],
  };

  test('shows the requester, the route, the items without prices and the approvers', () => {
    const html = buildPurchaseRequestHtml({
      request,
      statusLabel: 'Dalam pengadaan',
      company,
      requester: { name: 'Andi', title: 'Staff Housekeeping' },
      verifiedBy: { name: 'Maya', title: 'Staff Accounting' },
      departmentName: 'Umum',
      orderNumbers: ['PO/2026/11/011'],
      deliveryWarehouse: { code: 'GD-01', name: 'Gudang Utama' },
    });
    expect(html).toContain('Gudang tujuan');
    expect(html).toContain('GD-01 · Gudang Utama');
    expect(html).toContain('FORMULIR PERMINTAAN PEMBELIAN BARANG / JASA');
    expect(html).toContain('Dokumen internal');
    expect(html).not.toContain('Dalam pengadaan');
    expect(html).toContain('Vendor tunggal');
    expect(html).toContain('Tidak ada'); // no IOM
    expect(html).toContain('ATK &lt;lantai 1&gt;');
    expect(html).toContain('>Barang<');
    expect(html).toContain('>Jasa<');
    expect(html).toContain('2 item diminta');
    expect(html).toContain('Harga belum ditentukan');
    expect(html).not.toContain('Departemen');
    expect(html).not.toContain('Kepala Departemen Umum');
    expect(html).not.toContain('PO/2026/11/011');
    expect(html).not.toContain('Rp ');
  });

  test('a request without route says it is not chosen yet', () => {
    const html = buildPurchaseRequestHtml({ request: { ...request, procurement: {} }, statusLabel: 'Diajukan' });
    expect(html).toContain('Belum dipilih');
  });
});

describe('receipt PDF', () => {
  test('an FPB lists ordered, received and rejected quantities with totals', () => {
    const html = buildReceiptHtml({
      receipt: {
        transactionNumber: 'FPB/2026/11/0003',
        transactionDate: '2026-11-03',
        kind: 'GOODS',
        status: 'POSTED',
        deliveryNote: 'SJ-1',
        memo: 'Ongkir ditagih terpisah',
        items: [
          { purchaseOrderItem: 'a', description: 'Map', receivedQty: 100, rejectedQty: 2, unit: { name: 'pcs' } },
          { purchaseOrderItem: 'b', description: 'Kertas', receivedQty: 10, rejectedQty: 0, unit: { name: 'rim' } },
        ],
      },
      statusLabel: 'Dikonfirmasi',
      company,
      vendor,
      orderNumber: 'PO/2026/11/0045',
      orderLines: { a: { quantity: 102 }, b: { quantity: 10 } },
      createdBy: { name: 'Rudi', title: 'Kepala Gudang' },
      precision: 0,
    });
    expect(html).toContain('FORMULIR PENERIMAAN BARANG');
    expect(html).toContain('No. surat jalan');
    expect(html).toContain('102 pcs');
    expect(html).toContain('Total (pcs)');
    expect(html).toContain('Total (rim)');
    expect(html).not.toContain('>110<');
    expect(html).toContain('2 baris barang');
    expect(html).toContain('Ongkir ditagih terpisah');
    expect(html).not.toContain('Diserahkan vendor');
    expect(html).not.toContain('Disetujui oleh');
  });

  test('a BAPP lists the scope of work with its value, the approvals and three signatures', () => {
    const html = buildReceiptHtml({
      receipt: {
        transactionNumber: 'BAPP/2026/08/0002',
        transactionDate: '2026-08-28',
        kind: 'SERVICE',
        status: 'PENDING_APPROVAL',
        deliveryNote: 'BAPP-MTL-0828',
        amount: 6600000,
        items: [{ purchaseOrderItem: 'a', description: 'Servis AC', receivedQty: 1 }],
      },
      statusLabel: 'Menunggu approval',
      company,
      vendor,
      orderLines: { a: { quantity: 1, unitPrice: 6600000 } },
      approvals: [
        { name: 'Chief Finance', approved: true },
        { name: 'Building Manager', approved: false },
      ],
      precision: 0,
    });
    expect(html).toContain('BERITA ACARA<br>PEMERIKSAAN PEKERJAAN');
    expect(html).toContain('No. BAPP vendor');
    expect(html).toContain('1 lingkup pekerjaan');
    expect(html).toContain('Chief Finance (sudah), Building Manager (menunggu)');
    expect(html).toContain('Belum dilampirkan');
    expect(html).toContain('Rp 6.600.000');
    expect(html).toContain('Nilai pekerjaan diterima');
    expect(html).toContain('Diperiksa oleh');
  });
});

describe('bill PDF', () => {
  const bill = {
    transactionNumber: 'FKT/2026/11/0003',
    transactionDate: '2026-11-03',
    dueDate: '2026-12-03',
    vendorInvoiceNumber: 'INV-1',
    source: 'RECEIPT',
    termSnapshot: { name: 'CAD', dueBasis: 'receipt_date', dueDays: 0, advanceType: 'none', billingSplit: 'single' },
    items: [
      { goodsReceipt: 'r1', description: 'Map', quantity: 100, unit: { name: 'pcs' }, unitPrice: 3500 },
      { goodsReceipt: 'r1', description: 'Kertas', quantity: 10, unit: { name: 'rim' }, unitPrice: 56000 },
    ],
    subtotal: 910000,
    discountAmount: 0,
    taxAmount: 100100,
    finalAmount: 1010100,
    returnedAmount: 77700,
    creditAppliedAmount: 0,
    paidAmount: 0,
  };

  test('shows the source of each line, the return deduction and what is still owed, in words too', () => {
    const html = buildBillHtml({
      bill,
      display: { status: 'UNPAID', label: 'Belum dibayar' },
      company,
      vendor,
      docNumbers: { r1: 'FPB/2026/11/0003' },
      orderNumbers: ['PO/2026/11/0045'],
      receiptNumbers: ['FPB/2026/11/0003'],
      taxRates: [11],
      files: ['invoice.pdf'],
      remaining: 932400,
      precision: 0,
    });
    expect(html).toContain('FAKTUR PEMBELIAN');
    expect(html).not.toContain('class="badge"');
    expect(html).toContain('2 baris difaktur');
    expect(html).toContain('CAD - bayar setelah diterima - jatuh tempo saat penerimaan');
    expect(html).toContain('FPB/2026/11/0003');
    expect(html).toContain('PPN 11%');
    expect(html).toContain('Potongan retur');
    expect(html).toContain('-Rp 77.700');
    expect(html).toContain('Rp 932.400');
    expect(html).toContain('Sembilan ratus tiga puluh dua ribu empat ratus rupiah');
    expect(html).toContain('Belum ada Payment Request atas faktur ini.');
    expect(html).toContain('invoice.pdf');
  });

  test('a bill without order says so and lists its payment requests', () => {
    const html = buildBillHtml({
      bill: { ...bill, source: 'MANUAL', items: [], returnedAmount: 0 },
      display: { status: 'PAID', label: 'Lunas' },
      paymentRequests: [{ transactionNumber: 'PP/2026/11/0001', statusLabel: 'Dibayar', amount: 1010100 }],
      remaining: 0,
      precision: 0,
    });
    expect(html).toContain('Tanpa PO');
    expect(html).toContain('PP/2026/11/0001 · Dibayar · Rp 1.010.100');
  });

  test('an expense PDF names additive and deductible taxes on each line and in totals', () => {
    const html = buildBillHtml({
      bill: {
        ...bill,
        type: 'biaya',
        items: [
          {
            description: 'Jasa kantor',
            quantity: 1,
            unitPrice: 10000,
            amount: 10000,
            tax: { name: 'PPN 11%' },
            taxAmount: 1100,
            expenseWithholdingTax: { name: 'PPh 23' },
            expenseWithholdingAmount: 200,
          },
        ],
        subtotal: 10000,
        taxAmount: 1100,
        withholdingAmount: 200,
        finalAmount: 10900,
        total: 11100,
        returnedAmount: 0,
        creditAppliedAmount: 0,
      },
      remaining: 10900,
      precision: 0,
    });
    expect(html).toContain('BIAYA');
    expect(html).toContain('PPN 11% +Rp 1.100');
    expect(html).toContain('PPh 23 -Rp 200');
    expect(html).not.toContain('PPh dipotong');
  });
});

describe('procurement PDF', () => {
  test('compares vendor quotations and marks the selected vendor', () => {
    const request = {
      transactionNumber: 'FPPBJ/2026/12/0001',
      transactionDate: '2026-12-01',
      purpose: 'Pengadaan kertas',
      items: [{ _id: 'item-1', description: 'Kertas A4', quantity: 10, unit: { name: 'rim' } }],
      procurement: {
        route: 'BIDDING',
        winner: 'vendor-1',
        quotes: [
          {
            _id: 'quote-1',
            vendor: { _id: 'vendor-1', companyName: 'PT Alfa' },
            quotationNumber: 'Q-1',
            lines: [{ requestItem: 'item-1', unitPrice: 10000, tax: { rate: 11 } }],
          },
        ],
      },
    };
    const html = buildProcurementHtml({
      request,
      procurementView: {
        biddingNumber: 'BID/2026/12/0001',
        statusLabel: 'Disetujui',
        precision: 0,
        estimatedValue: 111000,
        quotes: [{ id: 'quote-1', subtotal: 100000, discountAmount: 0, taxAmount: 11000, total: 111000, score: 4.2 }],
      },
      company,
      departmentName: 'Umum',
      precision: 0,
    });
    expect(html).toContain('DOKUMEN PENGADAAN');
    expect(html).toContain('BID/2026/12/0001');
    expect(html).toContain('PT Alfa');
    expect(html).toContain('VENDOR TERPILIH');
    expect(html).toContain('Q-1');
    expect(html).toContain('Rp 111.000');
  });
});

describe('payment request PDF', () => {
  test('omits transfer section when the PR has no linked transfer', () => {
    const html = buildPaymentRequestHtml({
      request: { transactionNumber: 'PR/1', kind: 'DP', amount: 100000, fundingTransferRefs: [] },
      purchaseOrderRef: { transactionNumber: 'PO/1' },
    });
    expect(html).toContain('TOTAL PEMBAYARAN');
    expect(html).toContain('<title>Payment Request PR/1</title>');
    expect(html).not.toContain('ACCOUNT IN · PEMINDAHBUKUAN');
  });

  test('shows the source order of a settlement bill', () => {
    const html = buildPaymentRequestHtml({
      request: {
        transactionNumber: 'PR/2026/12/0042',
        transactionDate: '2026-12-09',
        kind: 'SETTLEMENT',
        amount: 200000,
        items: [{ amount: 200000 }],
      },
      itemRefs: [
        {
          bill: { transactionNumber: 'FKT/2026/12/0040' },
          purchaseOrderRefs: [{ transactionNumber: 'PO/2026/12/0021' }],
        },
      ],
    });
    expect(html).toContain('PO/2026/12/0021');
    expect(html).toContain('RINGKASAN DANA DAN TRANSFER');
  });

  test('shows the DP source, vendor bank account and requested amount', () => {
    const html = buildPaymentRequestHtml({
      request: {
        transactionNumber: 'PP/2026/12/0001',
        transactionDate: '2026-12-02',
        kind: 'DP',
        status: 'APPROVED',
        statusLabel: 'Menunggu PV',
        amount: 500000,
        vendor: 'vendor-1',
        fundingBalanceAtSubmit: 800000,
        funding: { account: { accountNumber: '1-100', name: 'Bank' }, balance: 800000 },
        fundingTransferRefs: [{ transactionNumber: 'TRF/1', amount: 100000 }],
      },
      company,
      vendor: { companyName: 'PT Alfa' },
      purchaseOrderRef: { transactionNumber: 'PO/2026/12/0001' },
      vendorBankAccounts: [
        {
          vendor: 'vendor-1',
          vendorName: 'PT Alfa',
          bankAccounts: [{ bankName: 'BCA', accountNumber: '123', accountHolder: 'PT Alfa' }],
        },
      ],
      signatures: [{ caption: 'Diajukan oleh', name: 'Andi' }],
      precision: 0,
    });
    expect(html).toContain('PAYMENT REQUEST');
    expect(html).toContain('PO/2026/12/0001');
    expect(html).toContain('123');
    expect(html).toContain('Rp 500.000');
    expect(html).toContain('TRF/1');
    expect(html).toContain('Rp 300.000');
    expect(html).toContain('Diajukan oleh');
  });
});

describe('payment voucher PDF', () => {
  test('states explicitly when no bank admin fee applies', () => {
    const html = buildPaymentVoucherHtml({ payment: { transactionNumber: 'PV/1', totalAmount: 100000, adminFee: 0 } });
    expect(html).toContain('<title>Payment Voucher PV/1</title>');
    expect(html).toContain('Tanpa biaya admin bank');
    expect(html).toContain('Rp 100.000,00');
  });

  test('shows source and target accounts, payment method and signatures', () => {
    const html = buildPaymentVoucherHtml({
      payment: {
        transactionNumber: 'PV/2026/12/0001',
        transactionDate: '2026-12-02',
        paidAt: '2026-12-03',
        status: 'PAID',
        totalAmount: 100000,
        adminFee: 2500,
        paymentMethod: { name: 'Transfer bank' },
        referenceNumber: 'TRX-1',
      },
      company,
      vendor: { companyName: 'PT Alfa' },
      rows: [{ description: 'Pembayaran faktur DP FKT/2026/12/0001', amount: 100000 }],
      destinationAccount: { accountNumber: '1-10600', name: 'Bank Operasional' },
      vendorBankAccounts: [{ bankName: 'BCA', accountNumber: '123', accountHolder: 'PT Alfa' }],
      signatures: [
        { caption: 'Diterbitkan oleh', name: 'Andi' },
        { caption: 'Disetujui oleh', name: 'Maya' },
      ],
      precision: 0,
    });
    expect(html).toContain('Pembayaran faktur DP FKT/2026/12/0001');
    expect(html).toContain('Transfer bank');
    expect(html).toContain('1-10600 · Bank Operasional');
    expect(html).toContain('BCA · 123');
    expect(html).toContain('biaya admin bank');
    expect(html).toContain('TOTAL KELUAR REKENING');
    expect(html).toContain('Rp 102.500');
    expect(html).toContain('Disetujui oleh');
    expect(html).not.toContain('Dibayar oleh');
  });
});

describe('pdfLayout', () => {
  test('the footer has the printed date and page numbers', () => {
    const footer = L.pageFooter('FKT/1', new Date('2026-11-04T03:00:00Z'));
    expect(footer).toContain('Dicetak 4 Nov 2026 dari Jurnal Accounting');
    expect(footer).toContain('<span class="totalPages"></span>');
  });

  test('a long one-line title is set smaller so it stays on one line', () => {
    expect(L.head({ title: 'FORMULIR PENERIMAAN BARANG', number: 'X' })).toContain('<h1 class="long">');
    expect(L.head({ title: ['BERITA ACARA', 'PEMERIKSAAN PEKERJAAN'], number: 'X' })).toContain('<h1>');
  });
});
