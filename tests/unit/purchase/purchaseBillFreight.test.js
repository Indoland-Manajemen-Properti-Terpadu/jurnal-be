const { buildBillJournalLines } = require('../../../src/modules/purchaseBill/purchaseBill.journal');

const accounts = { payable: 'AP', discount: 'DISC', withholding: 'PPH', accrual: 'BDBD' };

describe('bill journal with freight', () => {
  // the receipt accrued DPP + freight (Dr Persediaan / Cr BDBD 1.001.000); the bill of the same goods clears it
  test('clears the accrual of DPP + freight and leaves no price difference', () => {
    const lines = buildBillJournalLines({
      items: [
        {
          expenseAccount: 'INV',
          taxAccount: null,
          amount: 350000,
          discountAmount: 0,
          freightAmount: 35000,
          taxAmount: 0,
          capitalizeDiscount: true,
          accrualCleared: 385000,
        },
        {
          expenseAccount: 'INV',
          taxAccount: null,
          amount: 560000,
          discountAmount: 0,
          freightAmount: 56000,
          taxAmount: 0,
          capitalizeDiscount: true,
          accrualCleared: 616000,
        },
      ],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 1001000 },
      description: 'Faktur',
    });
    expect(lines).toEqual([
      { account: 'BDBD', description: 'Faktur', debit: 1001000, credit: 0 },
      { account: 'AP', description: 'Faktur', debit: 0, credit: 1001000 },
    ]);
  });

  test('freight on the invoice that the order did not carry is a price difference on the inventory account', () => {
    // vendor invoices Rp 100.000 of freight where the order had 91.000: the receipt accrued 1.001.000
    const lines = buildBillJournalLines({
      items: [
        {
          expenseAccount: 'INV',
          taxAccount: null,
          amount: 350000,
          discountAmount: 0,
          freightAmount: 38461.54,
          taxAmount: 0,
          capitalizeDiscount: true,
          accrualCleared: 385000,
        },
        {
          expenseAccount: 'INV',
          taxAccount: null,
          amount: 560000,
          discountAmount: 0,
          freightAmount: 61538.46,
          taxAmount: 0,
          capitalizeDiscount: true,
          accrualCleared: 616000,
        },
      ],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 1010000 },
      description: 'Faktur',
    });
    const debit = (account) => lines.filter((l) => l.account === account).reduce((s, l) => s + l.debit, 0);
    expect(debit('BDBD')).toBe(1001000);
    expect(debit('INV')).toBe(9000);
    expect(lines.find((l) => l.account === 'AP').credit).toBe(1010000);
  });

  test('a bill without freight is unchanged', () => {
    const lines = buildBillJournalLines({
      items: [
        {
          expenseAccount: 'INV',
          taxAccount: null,
          amount: 1000,
          discountAmount: 0,
          taxAmount: 0,
          capitalizeDiscount: true,
          accrualCleared: 0,
        },
      ],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 1000 },
      description: 'Faktur',
    });
    expect(lines).toEqual([
      { account: 'INV', description: 'Faktur', debit: 1000, credit: 0 },
      { account: 'AP', description: 'Faktur', debit: 0, credit: 1000 },
    ]);
  });
});
