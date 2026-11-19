const validation = require('../../../src/modules/saleOrder/saleOrder.validations');

const customer = '507f1f77bcf86cd799439011';
const base = {
  customer,
  transactionDate: '2026-11-01',
  items: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }],
};
const check = (schema, body) => schema.body.validate(body);

describe('saleOrder.validations', () => {
  test('accepts a minimal valid body', () => {
    expect(check(validation.createSaleOrder, base).error).toBeUndefined();
  });

  test('rejects empty items', () => {
    expect(check(validation.createSaleOrder, { ...base, items: [] }).error).toBeDefined();
  });

  test('rejects targetDate before transactionDate', () => {
    const { error } = check(validation.createSaleOrder, { ...base, targetDate: '2026-10-31' });
    expect(error).toBeDefined();
    expect(error.message).toMatch(/target/i);
  });

  test('accepts an empty or equal targetDate', () => {
    expect(check(validation.createSaleOrder, { ...base, targetDate: null }).error).toBeUndefined();
    expect(check(validation.createSaleOrder, { ...base, targetDate: '2026-11-01' }).error).toBeUndefined();
  });

  test('rejects percentage discount above 100', () => {
    const body = { ...base, discountType: 'percentage', discountValue: 101 };
    expect(check(validation.createSaleOrder, body).error).toBeDefined();
  });

  test('cancel requires a reason', () => {
    expect(check(validation.cancelSaleOrder, {}).error).toBeDefined();
    expect(check(validation.cancelSaleOrder, { reason: 'pelanggan batal' }).error).toBeUndefined();
  });

  test('update accepts a partial body but not an empty one', () => {
    expect(check(validation.updateSaleOrder, {}).error).toBeDefined();
    expect(check(validation.updateSaleOrder, { memo: 'x' }).error).toBeUndefined();
  });

  test('from-quote accepts an empty body and an optional targetDate', () => {
    expect(check(validation.createFromQuote, {}).error).toBeUndefined();
    expect(check(validation.createFromQuote, { targetDate: '2026-12-01' }).error).toBeUndefined();
  });

  test('list query accepts the tabs and rejects an unknown tab', () => {
    ['running', 'finished', 'cancelled'].forEach((tab) => {
      expect(validation.getSaleOrders.query.validate({ tab }).error).toBeUndefined();
    });
    expect(validation.getSaleOrders.query.validate({ tab: 'nope' }).error).toBeDefined();
  });
});
