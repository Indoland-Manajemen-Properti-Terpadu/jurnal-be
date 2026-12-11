const validations = require('../../../src/modules/purchaseBill/purchaseBill.validations');

const objectId = '507f1f77bcf86cd799439011';
const draft = (tags) => ({
  vendor: objectId,
  transactionDate: '2026-12-07',
  payLater: true,
  dueDate: '2026-12-21',
  pphType: 'none',
  lines: [
    {
      category: 'Biaya listrik kantor',
      description: 'Tagihan Desember',
      gross: 125000,
      account: '507f1f77bcf86cd799439013',
      ppn: false,
    },
  ],
  tags,
});

describe('expense tags validation', () => {
  test('accepts site tag ids on drafts and as a list filter', () => {
    expect(validations.createExpenseDraft.body.validate(draft([objectId])).error).toBeUndefined();
    expect(validations.getExpenses.query.validate({ tag: objectId }).error).toBeUndefined();
  });

  test('rejects invalid tag ids and more than twenty tags', () => {
    expect(validations.createExpenseDraft.body.validate(draft(['not-an-id'])).error).toBeDefined();
    expect(validations.createExpenseDraft.body.validate(draft(Array(21).fill(objectId))).error).toBeDefined();
    expect(validations.getExpenses.query.validate({ tag: 'not-an-id' }).error).toBeDefined();
  });

  test('validates the expense tag lookup and create inputs', () => {
    expect(validations.getExpenseTags.query.validate({ limit: 100, search: 'lobby' }).error).toBeUndefined();
    expect(validations.createExpenseTag.body.validate({ name: ' Lobby ' }).error).toBeUndefined();
    expect(validations.createExpenseTag.body.validate({ name: ' ' }).error).toBeDefined();
  });
});
