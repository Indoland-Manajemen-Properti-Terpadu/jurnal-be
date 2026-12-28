const { salesPdfModel, renderSalesPdf, salesPdfOptions } = require('../../../src/modules/sale/sale.documentPdf');

const item = {
  product: { name: 'Pintu' },
  description: 'Ukuran khusus',
  quantity: 2,
  unitPrice: 100,
  amount: 200,
  discountAmount: 0,
  taxAmount: 22,
  taxBreakdown: [{ name: 'PPN 11%', effect: 'add', amount: 22 }],
};
const base = {
  transactionNumber: 'DOC-1',
  transactionDate: '2026-12-26',
  customer: { displayName: 'Pelanggan', emails: ['customer@example.com'] },
  items: [item],
  subtotal: 200,
  taxAmount: 22,
  taxBreakdown: [{ name: 'PPN 11%', effect: 'add', amount: 22 }],
  finalAmount: 222,
  memo: 'MEMO RAHASIA',
};

describe('sales PDF models', () => {
  test.each([
    ['quote', 'PENAWARAN HARGA', { validUntil: '2026-12-31', status: 'SENT' }],
    ['order', 'PESANAN PENJUALAN', { targetDate: '2026-12-31', status: 'CONFIRMED' }],
    ['return', 'RETUR PENJUALAN', { status: 'POSTED', saleNumber: 'INV-1', net: 200, appliedToInvoice: 100 }],
  ])('%s uses one renderer with Indonesian status and hides memo', (kind, title, extra) => {
    const model = salesPdfModel(kind, { ...base, ...extra }, 3, { status: kind === 'return' ? 'ISSUED' : extra.status });
    const html = renderSalesPdf(model, { name: 'Perusahaan' });
    expect(html).toContain(title);
    expect(html).toContain('Pelanggan');
    expect(html).toContain('customer@example.com');
    expect(html).toContain('Pintu');
    expect(html).toContain('Rp 222,000');
    expect(html).not.toContain('MEMO RAHASIA');
    expect(html).not.toContain(`>${extra.status}<`);
  });

  test('payment PDF contains only the selected payment, not invoice totals or another installment', () => {
    const payment = {
      transactionNumber: 'PAY-1',
      paymentDate: '2026-12-26',
      amount: 75,
      memo: 'MEMO RAHASIA',
      sale: { transactionNumber: 'INV-1', finalAmount: 222, paidAmount: 150 },
      paymentMethod: { name: 'Transfer' },
      depositAccount: { name: 'Bank' },
    };
    const model = salesPdfModel('payment', payment, 2, { customer: base.customer });
    const html = renderSalesPdf(model, { name: 'Perusahaan' });
    expect(html).toContain('PEMBAYARAN MASUK');
    expect(html).toContain('PAY-1');
    expect(html).toContain('INV-1');
    expect(html).toContain('Rp 75,00');
    expect(html).not.toContain('Rp 150,00');
    expect(html).not.toContain('Rp 222,00');
    expect(html).not.toContain('MEMO RAHASIA');
    expect(salesPdfOptions('PAY-1').footerTemplate).toContain('pageNumber');
  });

  test('escapes database text in HTML', () => {
    const model = salesPdfModel('quote', { ...base, transactionNumber: '<script>', message: '<b>Halo</b>' }, 2);
    const html = renderSalesPdf(model, { name: 'Perusahaan' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;Halo&lt;/b&gt;');
  });
});
