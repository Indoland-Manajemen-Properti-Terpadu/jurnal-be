const validation = require('../../../src/modules/sale/sale.validations');

const base = {
  customer: '507f1f77bcf86cd799439011',
  transactionDate: '2026-12-09',
  dueDate: '2026-12-09',
  items: [{ product: '507f1f77bcf86cd799439012', quantity: 1, unitPrice: 1000 }],
};

describe('sale date validation', () => {
  test('accepts an invoice due on or after its date', () => {
    expect(validation.createSale.body.validate(base).error).toBeUndefined();
    expect(validation.createSale.body.validate({ ...base, dueDate: '2026-12-10' }).error).toBeUndefined();
  });

  test('rejects a due date before the invoice date', () => {
    expect(validation.createSale.body.validate({ ...base, dueDate: '2026-09-10' }).error).toBeDefined();
  });
});
