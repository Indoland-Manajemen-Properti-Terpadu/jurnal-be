const { buildPurchaseOrderHtml, termText } = require('../../../src/modules/purchaseOrder/purchaseOrder.pdf');

const order = {
  transactionNumber: 'PO/2026/11/0011',
  transactionDate: '2026-11-03',
  expectedDate: '2026-12-15',
  items: [{ description: 'Kertas <A4>', quantity: 50, unit: { name: 'rim' }, unitPrice: 56000 }],
  subtotal: 2800000,
  discountAmount: 0,
  taxAmount: 308000,
  total: 3108000,
};

describe('termText', () => {
  test('names the term and when it is due', () => {
    expect(termText({ name: 'CAD', dueBasis: 'receipt_date', dueDays: 0 })).toBe('CAD · jatuh tempo saat penerimaan');
    expect(termText({ name: 'Net 30', dueBasis: 'vendor_invoice_date', dueDays: 30 })).toBe(
      'Net 30 · jatuh tempo 30 hari sejak faktur'
    );
    expect(termText({ name: 'CBD', advanceType: 'full' })).toBe('CBD · dibayar di muka');
    expect(termText(null)).toBe('-');
  });
});

describe('buildPurchaseOrderHtml', () => {
  test('shows the order, escapes data and uses the precision', () => {
    const html = buildPurchaseOrderHtml({
      order,
      statusLabel: 'Dikirim ke vendor',
      vendor: { name: 'PT Alfa', pic: 'Rina' },
      taxRates: [11],
      precision: 0,
    });
    expect(html).toContain('PURCHASE ORDER');
    expect(html).toContain('Kertas &lt;A4&gt;');
    expect(html).toContain('PPN 11%');
    expect(html).toContain('Rp 3.108.000');
    expect(html).toContain('Total PO');
  });

  test('a work order is an SPK with a target date', () => {
    const html = buildPurchaseOrderHtml({ order: { ...order, isService: true }, precision: 2 });
    expect(html).toContain('SURAT PERINTAH KERJA');
    expect(html).toContain('Target selesai');
    expect(html).toContain('Total SPK');
  });
});
