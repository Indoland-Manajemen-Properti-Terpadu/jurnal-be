/** Synthetic documents for cross-format export and page-layout regression checks. */
const company = {
  name: 'PT Contoh Sejahtera',
  address: 'Jl. Contoh No. 1, Jakarta',
  npwp: '00.123.456.7-890.000',
  phone: '021-555',
};
const vendor = {
  _id: 'v1',
  name: 'PT Alfa',
  companyName: 'PT Alfa',
  bank: 'BCA 0012345678 a.n. PT Alfa',
  npwp: '01.234',
  pic: 'Rina',
};
const signature = {
  caption: 'Diajukan oleh',
  name: 'Andi',
  title: 'Finance',
  action: 'Diajukan',
  at: '2026-12-21T03:00:00Z',
  qr: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+cHioAAAAASUVORK5CYII=',
  verificationUrl: 'https://example.test/verify/doc',
};
const item = {
  _id: 'i1',
  description: 'Kertas A4 <premium>',
  specification: '80 gram',
  quantity: 2,
  unit: { name: 'rim' },
  unitPrice: 10000.1234,
  amount: 20000.2468,
};
const base = { transactionDate: '2026-12-21', status: 'APPROVED', memo: 'Catatan dokumen', items: [item] };
const common = { company, vendor, precision: 3, signatures: [signature] };
const fixtures = {
  requests: {
    ...common,
    requester: { name: 'Andi', title: 'Finance' },
    deliveryWarehouse: { name: 'Gudang Utama', code: 'GD1' },
    request: {
      ...base,
      transactionNumber: 'FPPBJ/2026/12/001',
      purpose: 'Persediaan kantor',
      iom: { number: 'IOM/001', date: '2026-12-20', attachments: [{ fileName: 'memo.pdf' }] },
      procurement: { route: 'SINGLE' },
      items: [{ ...item, kind: 'GOODS' }],
    },
  },
  orders: {
    ...common,
    requestNumber: 'FPPBJ/2026/12/001',
    shipTo: { name: 'Gudang Utama', code: 'GD1', address: 'Jl. Contoh 2' },
    order: {
      ...base,
      transactionNumber: 'PO/2026/12/001',
      expectedDate: '2026-12-25',
      termSnapshot: { name: 'NET 30', dueDays: 30 },
      subtotal: 20000.2468,
      total: 22200.273948,
      taxAmount: 2200.027148,
    },
    taxRates: [11],
  },
  receipts: {
    ...common,
    orderNumber: 'PO/2026/12/001',
    createdBy: { name: 'Budi' },
    orderLines: { i1: { quantity: 3 }, i2: { quantity: 4 } },
    receipt: {
      ...base,
      transactionNumber: 'FPB/2026/12/001',
      kind: 'GOODS',
      status: 'POSTED',
      deliveryNote: 'SJ/001',
      items: [
        { ...item, purchaseOrderItem: 'i1', receivedQty: 2, rejectedQty: 1 },
        { description: 'Pulpen', purchaseOrderItem: 'i2', unit: { name: 'pcs' }, receivedQty: 4, rejectedQty: 0 },
      ],
    },
  },
  bills: {
    ...common,
    orderNumbers: ['PO/2026/12/001'],
    receiptNumbers: ['FPB/2026/12/001'],
    docNumbers: { r1: 'FPB/2026/12/001' },
    files: ['invoice.pdf'],
    paymentRequests: [{ transactionNumber: 'PR/2026/12/001', statusLabel: 'Disetujui', amount: 1000.1234 }],
    remaining: 20700.027148,
    bill: {
      ...base,
      transactionNumber: 'FKT/2026/12/001',
      vendorInvoiceNumber: 'INV/001',
      dueDate: '2027-01-20',
      status: 'UNPAID',
      subtotal: 20000.2468,
      taxAmount: 2200.027148,
      finalAmount: 22200.273948,
      returnedAmount: 500.1234,
      paidAmount: 1000.1234,
      items: [{ ...item, goodsReceipt: 'r1' }],
    },
    taxRates: [11],
  },
  payments: {
    ...common,
    request: {
      ...base,
      transactionNumber: 'PR/2026/12/001',
      vendor: 'v1',
      kind: 'SETTLEMENT',
      amount: 20000.2468,
      paymentSchedule: '2026-12-25',
      items: [{ amount: 10000.1234 }, { amount: 10000.1234 }],
      fundingBalanceAtSubmit: 100000.6789,
      funding: { account: { accountNumber: '1-100', name: 'Bank Operasional' }, balance: 999999 },
      fundingTransferRefs: [
        {
          transactionNumber: 'TRF/001',
          amount: 50000.5678,
          sourceAccount: '1-200 · Bank Cadangan',
          sourceBalanceAtSubmit: 200000.1234,
        },
      ],
    },
    vendorBankAccounts: [
      { vendor: 'v1', vendorName: 'PT Alfa', bankAccounts: [{ bankName: 'BCA', accountNumber: '0012345678' }] },
      { vendor: 'v2', vendorName: 'PT Beta', bankAccounts: [{ bankName: 'BNI', accountNumber: '0098765432' }] },
    ],
    itemRefs: [
      { vendor: 'v1', bill: { transactionNumber: 'FKT/001' }, purchaseOrderRefs: [{ transactionNumber: 'PO/001' }] },
      { vendor: 'v2', bill: { transactionNumber: 'FKT/002' }, purchaseOrderRefs: [{ transactionNumber: 'SPK/002' }] },
    ],
    files: ['pengajuan.pdf'],
  },
  vouchers: {
    ...common,
    payment: {
      ...base,
      transactionNumber: 'PV/2026/12/001',
      status: 'PAID',
      paidAt: '2026-12-21',
      totalAmount: 20000.2468,
      adminFee: 2500.1234,
      paymentRequestNumbers: ['PR/2026/12/001'],
      paymentMethod: { name: 'Transfer bank' },
      referenceNumber: 'TRX/001',
    },
    rows: [{ description: 'Pembayaran faktur FKT/001', vendorInvoiceNumber: 'INV/001', amount: 20000.2468 }],
    destinationAccount: { accountNumber: '1-100', name: 'Bank Operasional' },
    vendorBankAccounts: [{ bankName: 'BCA', accountNumber: '0012345678', accountHolder: 'PT Alfa' }],
    journalRef: { transactionNumber: 'JU/001' },
    proofFiles: ['bukti-bayar.pdf'],
  },
  procurement: {
    ...common,
    request: {
      ...base,
      transactionNumber: 'FPPBJ/2026/12/001',
      purpose: 'Persediaan kantor',
      procurement: {
        route: 'BIDDING',
        status: 'APPROVED',
        winner: vendor,
        negotiationNote: 'Diskon disepakati',
        negotiationAttachments: [{ fileName: 'negosiasi.pdf' }],
        quotes: [
          {
            _id: 'q1',
            vendor,
            quotationNumber: 'Q/001',
            validUntil: '2026-12-30',
            leadDays: 2,
            attachments: [{ fileName: 'penawaran.pdf' }],
            lines: [{ requestItem: 'i1', unitPrice: 11000, finalPrice: 10000.1234, tax: { rate: 11 } }],
            scores: { price: 4, spec: 5 },
          },
        ],
      },
    },
    procurementView: {
      biddingNumber: 'BID/2026/12/001',
      estimatedValue: 22200.273948,
      quotes: [{ id: 'q1', subtotal: 20000.2468, taxAmount: 2200.027148, total: 22200.273948 }],
    },
  },
};
module.exports = { fixtures, signature, item, vendor };
