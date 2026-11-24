const { buildPurchaseRequestHtml } = require('../../../src/modules/purchaseRequest/purchaseRequest.pdf');
const { buildReceiptHtml } = require('../../../src/modules/goodsReceipt/goodsReceipt.pdf');
const { buildBillHtml } = require('../../../src/modules/purchaseBill/purchaseBill.pdf');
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
    expect(html).toContain('FORMULIR PERMINTAAN<br>PEMBELIAN BARANG / JASA');
    expect(html).toContain('Dokumen internal');
    expect(html).toContain('Dalam pengadaan');
    expect(html).toContain('Vendor tunggal');
    expect(html).toContain('Tidak ada'); // no IOM
    expect(html).toContain('ATK &lt;lantai 1&gt;');
    expect(html).toContain('>Barang<');
    expect(html).toContain('>Jasa<');
    expect(html).toContain('2 item diminta');
    expect(html).toContain('Harga belum ditentukan');
    expect(html).toContain('Kepala Departemen Umum');
    expect(html).toContain('PO/2026/11/011');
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
    expect(html).toContain('Total diterima');
    expect(html).toContain('>110<');
    expect(html).toContain('2 baris barang');
    expect(html).toContain('Ongkir ditagih terpisah');
    expect(html).toContain('Diserahkan vendor');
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
    expect(html).toContain('Belum dibayar');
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
