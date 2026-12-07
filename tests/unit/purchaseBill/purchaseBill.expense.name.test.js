const validations = require('../../../src/modules/purchaseBill/purchaseBill.validations');

const draft = (category) => ({
  vendor: '507f1f77bcf86cd799439011',
  department: '507f1f77bcf86cd799439012',
  transactionDate: '2026-12-07',
  payLater: true,
  dueDate: '2026-12-21',
  lines: [{ category, description: 'Tagihan Desember', gross: 125000 }],
});

describe('expense name validation', () => {
  test('accepts a user-entered expense name outside legacy categories', () => {
    expect(validations.createExpenseDraft.body.validate(draft('Biaya listrik kantor')).error).toBeUndefined();
    expect(validations.getExpenses.query.validate({ category: 'Biaya listrik' }).error).toBeUndefined();
  });

  test('requires a nonblank name of at most 100 characters', () => {
    expect(validations.createExpenseDraft.body.validate(draft('   ')).error).toBeDefined();
    expect(validations.createExpenseDraft.body.validate(draft('x'.repeat(101))).error).toBeDefined();
  });
});
