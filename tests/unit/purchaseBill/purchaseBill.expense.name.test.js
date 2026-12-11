const validations = require('../../../src/modules/purchaseBill/purchaseBill.validations');

const draft = (category, department = null) => ({
  vendor: '507f1f77bcf86cd799439011',
  ...(department ? { department } : {}),
  transactionDate: '2026-12-07',
  payLater: true,
  dueDate: '2026-12-21',
  pphType: 'none',
  lines: [
    {
      category,
      description: 'Tagihan Desember',
      gross: 125000,
      account: '507f1f77bcf86cd799439013',
      ppn: false,
    },
  ],
});

describe('expense name validation', () => {
  test('accepts expense drafts without a department', () => {
    expect(validations.createExpenseDraft.body.validate(draft('Biaya listrik kantor')).error).toBeUndefined();
  });

  test('continues accepting an optional department for older clients', () => {
    expect(
      validations.createExpenseDraft.body.validate(draft('Biaya listrik kantor', '507f1f77bcf86cd799439012')).error
    ).toBeUndefined();
  });

  test('accepts a user-entered expense name outside legacy categories', () => {
    expect(validations.createExpenseDraft.body.validate(draft('Biaya listrik kantor')).error).toBeUndefined();
    expect(validations.getExpenses.query.validate({ category: 'Biaya listrik' }).error).toBeUndefined();
  });

  test('requires a nonblank name of at most 100 characters', () => {
    expect(validations.createExpenseDraft.body.validate(draft('   ')).error).toBeDefined();
    expect(validations.createExpenseDraft.body.validate(draft('x'.repeat(101))).error).toBeDefined();
  });
});
