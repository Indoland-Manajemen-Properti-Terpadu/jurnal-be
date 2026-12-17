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
  total: 1000,
  finalAmount: 1000,
  paidAmount: 400,
  remainingAmount: 600,
  ...overrides,
});

describe('generateInvoiceHtml', () => {
  test('shows the number, customer, status label and what is still owed', () => {
    const html = generateInvoiceHtml(makeSale(), { siteName: 'Paladian Park' });
    expect(html).toContain('INV-1');
    expect(html).toContain('Budi');
    expect(html).toContain('Paladian Park');
    expect(html).toContain('Belum Lunas');
    expect(html).toContain('Rp 600');
  });

  test('a draft shows no payment summary', () => {
    const html = generateInvoiceHtml(makeSale({ status: 'DRAFT' }));
    expect(html).toContain('Draft');
    expect(html).not.toContain('Sisa Tagihan');
  });

  test('user text is escaped', () => {
    const html = generateInvoiceHtml(makeSale({ memo: '<script>alert(1)</script>' }));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('shows additive and deductible taxes on the line and in the invoice total', () => {
    const taxBreakdown = [
      { tax: 'vat', name: 'PPN 11%', effect: 'add', amount: 110 },
      { tax: 'withholding', name: 'PPh 23', effect: 'deduct', amount: 25 },
    ];
    const html = generateInvoiceHtml(
      makeSale({
        items: [{ product: { name: 'Listrik' }, quantity: 1, unitPrice: 1000, amount: 1000, taxBreakdown }],
        taxBreakdown,
        taxAmount: 110,
        withholdingAmount: 25,
        finalAmount: 1085,
      })
    );

    expect(html).toContain('PPN 11% · PPh 23');
    expect(html).toContain('PPN 11%</span><b>+ Rp 110');
    expect(html).toContain('PPh 23</span><b>− Rp 25');
    expect(html).toContain('Total Akhir</span><span class="amt">Rp 1.085');
  });
});
