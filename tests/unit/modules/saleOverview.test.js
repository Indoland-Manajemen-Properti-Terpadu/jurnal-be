const { buildSaleOverview } = require('../../../src/modules/sale/saleOverview.calc');

const asOf = new Date('2026-11-26T12:00:00+07:00');
const base = { sales: [], payments: [], returns: [], quotes: [], orders: [], asOf, precision: 3 };

describe('sales overview', () => {
  test('adds raw receivables before rounding and excludes draft and void invoices', () => {
    const result = buildSaleOverview({
      ...base,
      sales: [
        {
          _id: 'a',
          status: 'SENT',
          customer: 'c',
          transactionDate: asOf,
          dueDate: '2026-11-20',
          remainingAmount: 1.0005,
          subtotal: 5,
          discountAmount: 1,
        },
        {
          _id: 'b',
          status: 'SENT',
          customer: 'c',
          transactionDate: asOf,
          dueDate: '2026-12-20',
          remainingAmount: 1.0005,
          subtotal: 5,
          discountAmount: 1,
        },
        { _id: 'c', status: 'DRAFT', customer: 'c', remainingAmount: 100 },
        { _id: 'd', status: 'VOID', customer: 'c', remainingAmount: 100 },
      ],
    });
    expect(result.receivables.amount).toBe(2.001);
    expect(result.receivables.count).toBe(2);
    expect(result.unsentInvoices).toEqual({ count: 2, amount: 2.001 });
    expect(result.receivables.overdueCount).toBe(1);
    expect(result.aging.days1to30).toBe(1.001);
    expect(result.monthly.current).toBe(8);
    expect(result.workflow.drafts).toBe(1);
  });

  test('counts open invoices without a successful email send and sums their remaining amounts', () => {
    const result = buildSaleOverview({
      ...base,
      sales: [
        { _id: 'sent', status: 'SENT', customer: 'a', remainingAmount: 100, emailSentAt: asOf },
        { _id: 'unsent', status: 'SENT', customer: 'b', remainingAmount: 35.125 },
        { _id: 'draft', status: 'DRAFT', customer: 'c', remainingAmount: 99 },
        { _id: 'paid', status: 'PAID', customer: 'd', remainingAmount: 0 },
      ],
    });
    expect(result.unsentInvoices).toEqual({ count: 1, amount: 35.125 });
  });

  test('counts expired quotes as lost and keeps workflow stages exclusive', () => {
    const result = buildSaleOverview({
      ...base,
      quotes: [
        { _id: 'a', status: 'ACCEPTED', order: 'order1', customer: 'c' },
        { _id: 'b', status: 'SENT', validUntil: '2026-11-20', customer: 'c' },
        { _id: 'c', status: 'SENT', validUntil: '2026-12-20', customer: 'c', total: 10 },
      ],
      orders: [{ _id: 'order1', status: 'CONFIRMED', customer: 'c' }],
      returns: [
        { status: 'POSTED', creditRemaining: 1.0005 },
        { status: 'VOID', creditRemaining: 999 },
      ],
    });
    expect(result.quotes.conversionRate).toBe(50);
    expect(result.workflow.quotes).toBe(1);
    expect(result.workflow.orders).toBe(1);
    expect(result.credit.amount).toBe(1.001);
  });

  test('uses the selected period for its invoice and cash figures', () => {
    const result = buildSaleOverview({
      ...base,
      selectedPeriod: true,
      sales: [
        {
          _id: 'prior',
          status: 'SENT',
          customer: 'c',
          transactionDate: '2025-12-10',
          subtotal: 50,
          discountAmount: 0,
          remainingAmount: 20,
        },
      ],
      payments: [{ paymentDate: '2025-12-11', amount: 15 }],
      comparisonSales: [],
    });
    expect(result.monthly.current).toBe(50);
    expect(result.monthly.invoiceCount).toBe(1);
    expect(result.cash.amount).toBe(15);
  });
});
