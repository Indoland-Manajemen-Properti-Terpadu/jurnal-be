const { generateInvoiceHtml } = require('../../../src/modules/sale/sale.invoice');

const makeSale = (overrides = {}) => ({
  transactionNumber: 'INV-1',
  transactionDate: '2026-11-03',
  dueDate: '2099-11-10',
  status: 'SENT',
  customer: { displayName: 'Budi' },
  items: [{ product: { name: 'Listrik' }, description: 'Okt', quantity: 1, unitPrice: 1000, taxAmount: 0, amount: 1000 }],
  subtotal: 1000,
  taxAmount: 0,
  finalAmount: 1000,
  paidAmount: 400,
  remainingAmount: 600,
  ...overrides,
});

const render = (sale, extra = {}) =>
  generateInvoiceHtml(sale, { company: { name: 'Paladian Park' }, precision: 2, ...extra });

describe('customer-facing invoice PDF', () => {
  test('shows the reference layout, status and balance', () => {
    const html = render(makeSale());
    expect(html).toContain('FAKTUR PENJUALAN');
    expect(html).toContain('Paladian Park');
    expect(html).toContain('Budi');
    expect(html).toContain('Dibayar Sebagian');
    expect(render(makeSale({ paidAmount: 0, remainingAmount: 1000 }))).toContain('Belum Lunas');
    expect(html).toContain('Sisa tagihan');
    expect(html).toContain('Rp 600,00');
  });

  test('shows a return deduction and a cancelled invoice without raw status', () => {
    const html = render(
      makeSale({ status: 'VOID', finalAmount: 700, returnedAmount: 300, paidAmount: 0, remainingAmount: 0 })
    );
    expect(html).toContain('Potongan retur');
    expect(html).toContain('-Rp 300,00');
    expect(html).toContain('Pembatalan');
    expect(html).toContain('Dibatalkan');
    expect(html).not.toContain('>VOID<');
  });

  test('escapes public text and omits internal memo', () => {
    const html = render(makeSale({ message: '<b>Pesan</b>', memo: 'SECRET INTERNAL' }));
    expect(html).toContain('&lt;b&gt;Pesan&lt;/b&gt;');
    expect(html).not.toContain('SECRET INTERNAL');
    expect(html).not.toContain('<b>Pesan</b>');
  });

  test('uses tax rows and site decimal precision', () => {
    const taxes = [
      { name: 'PPN 11%', effect: 'add', amount: 110 },
      { name: 'PPh 23', effect: 'deduct', amount: 25 },
    ];
    const html = generateInvoiceHtml(
      makeSale({
        items: [{ product: { name: 'Listrik' }, quantity: 1, unitPrice: 1000, amount: 1000, taxBreakdown: taxes }],
        taxBreakdown: taxes,
        finalAmount: 1085,
      }),
      { precision: 3 }
    );
    expect(html).toContain('PPN 11%, PPh 23');
    expect(html).toContain('Rp 110,000');
    expect(html).toContain('-Rp 25,000');
    expect(html).toContain('Rp 1.085,000');
  });
});
