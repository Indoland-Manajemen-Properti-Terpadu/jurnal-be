const { attachOrders } = require('../../../src/modules/saleQuote/saleQuote.logic');

describe('attachOrders', () => {
  const orders = [{ _id: 'o1', transactionNumber: 'SO/2026/00001' }];

  test('a quote with an order gets its id and number', () => {
    const [quote] = attachOrders([{ id: 'q1', order: 'o1' }], orders);
    expect(quote.order).toEqual({ id: 'o1', transactionNumber: 'SO/2026/00001' });
  });

  test('a quote without an order stays null', () => {
    const [quote] = attachOrders([{ id: 'q2', order: null }], orders);
    expect(quote.order).toBeNull();
  });

  test('an order that is not found keeps the id and has no number', () => {
    const [quote] = attachOrders([{ id: 'q3', order: 'gone' }], orders);
    expect(quote.order).toEqual({ id: 'gone', transactionNumber: null });
  });
});
