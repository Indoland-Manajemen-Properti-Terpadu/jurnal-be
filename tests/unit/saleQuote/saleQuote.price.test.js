const { computeSaleTotals } = require('../../../src/modules/sale/sale.calc');
const { priceQuote } = require('../../../src/modules/saleQuote/saleQuote.logic');

const items = [
  { description: 'A', quantity: 3, unitPrice: 33333.33, taxRate: 0.11 },
  { description: 'B', quantity: 2, unitPrice: 12500, taxRate: 0 },
];
const data = { items, discountType: 'percentage', discountValue: 10 };

describe('priceQuote', () => {
  test.each([0, 2, 4])('matches computeSaleTotals for the same items at precision %i', (precision) => {
    const expected = computeSaleTotals({ ...data, precision });
    const priced = priceQuote(data, precision);
    expect(priced.total).toBe(expected.total);
    expect(priced.subtotal).toBe(expected.subtotal);
    expect(priced.taxAmount).toBe(expected.taxAmount);
    expect(priced.discountAmount).toBe(expected.discountAmount);
  });

  test('keeps the input fields on each item and adds amount, discountAmount and taxAmount', () => {
    const priced = priceQuote(data, 2);
    expect(priced.items).toHaveLength(2);
    expect(priced.items[0]).toMatchObject({ description: 'A', quantity: 3, unitPrice: 33333.33 });
    expect(priced.items[0].amount).toBeCloseTo(99999.99, 2);
    expect(priced.items[0]).toHaveProperty('discountAmount');
    expect(priced.items[0]).toHaveProperty('taxAmount');
  });

  test('item amounts add up to the subtotal', () => {
    const priced = priceQuote(data, 2);
    const sum = priced.items.reduce((acc, i) => acc + i.amount, 0);
    expect(sum).toBeCloseTo(priced.subtotal, 2);
  });

  test('the price-include-tax flag extracts the tax from the price', () => {
    const one = [{ quantity: 1, unitPrice: 111000, taxRate: 0.11 }];
    const priced = priceQuote({ items: one, isPriceIncludeTax: true }, 2);
    expect(priced.subtotal).toBe(100000);
    expect(priced.taxAmount).toBe(11000);
    expect(priced.total).toBe(111000);
  });

  test('a nominal discount larger than the subtotal never makes the total negative', () => {
    const one = [{ quantity: 1, unitPrice: 1000, taxRate: 0 }];
    const priced = priceQuote({ items: one, discountType: 'nominal', discountValue: 5000 }, 2);
    expect(priced.total).toBe(0);
  });
});
