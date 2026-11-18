const validation = require('../../../src/modules/saleQuote/saleQuote.validations');

const customer = '507f1f77bcf86cd799439011';
const base = {
  customer,
  transactionDate: '2026-11-01',
  validUntil: '2026-11-15',
  items: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }],
};
const check = (schema, body) => schema.body.validate(body);

describe('saleQuote.validations', () => {
  test('accepts a minimal valid body', () => {
    expect(check(validation.createSaleQuote, base).error).toBeUndefined();
  });

  test('rejects empty items', () => {
    expect(check(validation.createSaleQuote, { ...base, items: [] }).error).toBeDefined();
  });

  test('rejects validUntil before transactionDate', () => {
    const { error } = check(validation.createSaleQuote, { ...base, validUntil: '2026-10-31' });
    expect(error).toBeDefined();
    expect(error.message).toMatch(/berlaku/i);
  });

  test('accepts validUntil equal to transactionDate', () => {
    expect(check(validation.createSaleQuote, { ...base, validUntil: '2026-11-01' }).error).toBeUndefined();
  });

  test('rejects percentage discount above 100', () => {
    const body = { ...base, discountType: 'percentage', discountValue: 101 };
    expect(check(validation.createSaleQuote, body).error).toBeDefined();
  });

  test('accepts nominal discount above 100', () => {
    const body = { ...base, discountType: 'nominal', discountValue: 500 };
    expect(check(validation.createSaleQuote, body).error).toBeUndefined();
  });

  test('rejects an item with quantity 0', () => {
    const items = [{ description: 'x', quantity: 0, unitPrice: 1 }];
    expect(check(validation.createSaleQuote, { ...base, items }).error).toBeDefined();
  });

  test('void and reject require a reason', () => {
    expect(check(validation.voidSaleQuote, {}).error).toBeDefined();
    expect(check(validation.voidSaleQuote, { reason: 'salah harga' }).error).toBeUndefined();
    expect(check(validation.rejectSaleQuote, {}).error).toBeDefined();
    expect(check(validation.rejectSaleQuote, { reason: 'terlalu mahal' }).error).toBeUndefined();
  });

  test('update accepts a partial body but not an empty one', () => {
    expect(check(validation.updateSaleQuote, {}).error).toBeDefined();
    expect(check(validation.updateSaleQuote, { memo: 'x' }).error).toBeUndefined();
  });

  test('list query accepts the tab and rejects an unknown tab', () => {
    expect(validation.getSaleQuotes.query.validate({ tab: 'running' }).error).toBeUndefined();
    expect(validation.getSaleQuotes.query.validate({ tab: 'nope' }).error).toBeDefined();
  });
});
