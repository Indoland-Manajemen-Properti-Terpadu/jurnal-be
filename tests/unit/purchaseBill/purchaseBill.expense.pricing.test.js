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

  test('stores per-line PPh tax, payable account, and withheld amount', () => {
    const item = { expenseCategory: 'Jasa', expenseGross: 102000, expensePpn: false };
    const pricedLine = calculateExpense(
      {
        lines: [
          {
            gross: 102000,
            ppnRate: 0,
            pphRate: 2,
            pphTaxId: 'pph-tax',
            expenseWithholdingAccount: 'pph-payable',
            pphTaxCode: 'PPh Jasa 2%',
          },
        ],
      },
      2
    ).lines;

    expect(applyExpensePricing([item], pricedLine)[0]).toEqual({
      ...item,
      account: undefined,
      expensePpn: false,
      expenseTaxAccount: undefined,
      expenseWithholdingTax: 'pph-tax',
      expenseWithholdingAccount: 'pph-payable',
      expenseWithholdingAmount: 2040,
      amount: 102000,
      unitPrice: 102000,
      taxAmount: 0,
    });
  });
});
