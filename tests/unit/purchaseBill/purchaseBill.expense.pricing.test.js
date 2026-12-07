const { applyExpensePricing, calculateExpense } = require('../../../src/modules/purchaseBill/purchaseBill.expense');

describe('applyExpensePricing', () => {
  test('applies calculated account and tax fields to plain draft items', () => {
    const draftItems = [
      {
        expenseCategory: 'E2E biaya kantor',
        expenseGross: 111000,
        expensePpn: false,
        description: 'Pratinjau pajak E2E',
        unitPrice: 111000,
        amount: 111000,
        taxAmount: 0,
      },
    ];
    const { lines } = calculateExpense(
      {
        lines: [{ gross: 111000, ppn: true, expenseAccount: 'expense-account', expenseTaxAccount: 'vat-account' }],
        pphType: 'pph23',
      },
      2
    );

    expect(applyExpensePricing(draftItems, lines)).toEqual([
      {
        ...draftItems[0],
        account: 'expense-account',
        expensePpn: true,
        expenseTaxAccount: 'vat-account',
        amount: 100000,
        unitPrice: 100000,
        taxAmount: 11000,
      },
    ]);
  });
});
