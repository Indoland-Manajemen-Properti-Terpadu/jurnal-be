const {
  buildBillJournalLines,
  hasInventoryPriceVariance,
  inventoryPriceVarianceOf,
  buildInventoryVarianceReclassificationLines,
} = require('../../../src/modules/purchaseBill/purchaseBill.journal');

const billLines = (amount, accrualCleared, isInventory = true) =>
  buildBillJournalLines({
    items: [
      {
        expenseAccount: isInventory ? 'inventory' : 'purchase-cogs',
        taxAccount: null,
        amount,
        discountAmount: 0,
        freightAmount: 0,
        taxAmount: 0,
        capitalizeDiscount: isInventory,
        isInventory,
        accrualCleared,
      },
    ],
    accounts: {
      payable: 'payable',
      discount: null,
      withholding: null,
      accrual: 'unbilled',
      retention: null,
      inventoryPriceAdjustment: 'purchase-price-variance',
    },
    amounts: { withholdingAmount: 0, retentionAmount: 0, finalAmount: amount },
    description: 'Purchase bill',
  });

describe('buildBillJournalLines inventory price variance', () => {
  test('credits purchase price variance, not inventory, when the bill is cheaper than its receipt', () => {
    expect(billLines(80, 100)).toEqual([
      { account: 'purchase-price-variance', description: 'Purchase bill', debit: 0, credit: 20 },
      { account: 'unbilled', description: 'Purchase bill', debit: 100, credit: 0 },
      { account: 'payable', description: 'Purchase bill', debit: 0, credit: 80 },
    ]);
  });

  test('debits purchase price variance, not inventory, when the bill is more expensive than its receipt', () => {
    expect(billLines(120, 100)).toEqual([
      { account: 'purchase-price-variance', description: 'Purchase bill', debit: 20, credit: 0 },
      { account: 'unbilled', description: 'Purchase bill', debit: 100, credit: 0 },
      { account: 'payable', description: 'Purchase bill', debit: 0, credit: 120 },
    ]);
  });

  test('keeps the existing expense account for non-stocked lines', () => {
    expect(billLines(80, 100, false)).toEqual([
      { account: 'purchase-cogs', description: 'Purchase bill', debit: 0, credit: 20 },
      { account: 'unbilled', description: 'Purchase bill', debit: 100, credit: 0 },
      { account: 'payable', description: 'Purchase bill', debit: 0, credit: 80 },
    ]);
  });

  test('does not require a price adjustment when receipt and bill costs match', () => {
    expect(hasInventoryPriceVariance([{ isInventory: true, amount: 100, accrualCleared: 100 }])).toBe(false);
    expect(billLines(100, 100)).toEqual([
      { account: 'unbilled', description: 'Purchase bill', debit: 100, credit: 0 },
      { account: 'payable', description: 'Purchase bill', debit: 0, credit: 100 },
    ]);
  });

  test('reclassifies a past credit to inventory into the purchase variance account', () => {
    expect(
      buildInventoryVarianceReclassificationLines({
        inventoryAccount: 'inventory',
        adjustmentAccount: 'purchase-price-variance',
        variance: inventoryPriceVarianceOf({
          amount: 80,
          discountAmount: 0,
          freightAmount: 0,
          capitalizeDiscount: true,
          isInventory: true,
          accrualCleared: 100,
        }),
        description: 'Variance correction',
      })
    ).toEqual([
      { account: 'inventory', description: 'Variance correction', debit: 20, credit: 0 },
      { account: 'purchase-price-variance', description: 'Variance correction', debit: 0, credit: 20 },
    ]);
  });

  test('reclassifies a past debit to inventory into a debit to purchase variance', () => {
    expect(
      buildInventoryVarianceReclassificationLines({
        inventoryAccount: 'inventory',
        adjustmentAccount: 'purchase-price-variance',
        variance: 20,
        description: 'Variance correction',
      })
    ).toEqual([
      { account: 'inventory', description: 'Variance correction', debit: 0, credit: 20 },
      { account: 'purchase-price-variance', description: 'Variance correction', debit: 20, credit: 0 },
    ]);
  });
});
