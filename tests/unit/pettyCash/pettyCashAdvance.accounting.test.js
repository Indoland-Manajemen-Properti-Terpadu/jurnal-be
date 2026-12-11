const {
  isAdvanceAccount,
  cashSettlementLines,
  expectedFundGl,
} = require('../../../src/modules/pettyCash/pettyCashAdvance.accounting');
const calc = require('../../../src/modules/pettyCash/pettyCash.calc');

describe('petty cash advance accounting', () => {
  test('mapping accepts only postable debit current assets', () => {
    expect(isAdvanceAccount({ category: { categoryID: 'AR', isDebit: true } })).toBe(true);
    expect(isAdvanceAccount({ category: { categoryID: 'ALL', isDebit: true } })).toBe(true);
    [
      null,
      { category: { categoryID: 'BOP', isDebit: true } },
      { category: { categoryID: 'ALL', isDebit: false } },
      { category: { categoryID: 'AR', isDebit: true }, isContra: true },
      { category: { categoryID: 'AR', isDebit: true }, isArchived: true },
      { category: { categoryID: 'AR', isDebit: true }, deleted: true },
      { category: { categoryID: 'AR', isDebit: true }, subAccount: ['child'] },
      { category: { categoryID: 'AR', isDebit: true }, level: 'header' },
      { category: { categoryID: 'AR', isDebit: true }, isBankAndCash: true },
    ].forEach((account) => expect(isAdvanceAccount(account)).toBe(false));
  });

  test.each([200, -200, 0])('cash difference %s is balanced', (delta) => {
    const lines = cashSettlementLines({ advanceAccount: 'ADV', fundAccount: 'CASH', delta });
    expect(calc.isBalanced(lines)).toBe(true);
    expect(lines.length).toBe(delta ? 2 : 0);
    expect(lines[0]).toEqual(delta ? { account: delta > 0 ? 'CASH' : 'ADV', debit: 200 } : undefined);
  });

  test('reconciliation accounts for posted items and pocket costs without subtracting unposted expenses', () => {
    expect(
      expectedFundGl({ pagu: 5000, postedAdvanceAmount: 1000, postedVoucherAmount: 800, pendingPocketAdjustment: 20 })
    ).toBe(3180);
    expect(expectedFundGl({ pagu: 5000 })).toBe(5000);
    expect(expectedFundGl({ pagu: 5000, pendingPocketAdjustment: -20 })).toBe(5020);
  });

  test('reimbursement of a posted advance voucher contains funding only, including VAT', () => {
    const entries = calc.datedReimbursementJournals({
      vouchers: [
        {
          expenseJournal: 'posted',
          transactionDate: '2026-11-30',
          lines: [{ expenseAccount: 'EXP', amount: 800, taxAmount: 88, taxAccount: 'VAT' }],
        },
      ],
      fundAccount: 'CASH',
      bankAccount: 'BANK',
      varianceAmount: 0,
      totalAmount: 888,
      disbursementDate: '2026-12-10',
    });
    expect(entries).toEqual([
      {
        date: '2026-12-10',
        kind: 'FUNDING',
        lines: [
          { account: 'CASH', debit: 888, credit: 0 },
          { account: 'BANK', debit: 0, credit: 888 },
        ],
      },
    ]);
  });

  test('mixed reimbursement posts only legacy/direct expenses, while replenishing every voucher', () => {
    const entries = calc.datedReimbursementJournals({
      vouchers: [
        {
          expenseJournal: 'posted',
          transactionDate: '2026-11-30',
          lines: [{ expenseAccount: 'POSTED', amount: 800, taxAmount: 0 }],
        },
        {
          transactionDate: '2026-12-01',
          lines: [{ expenseAccount: 'LEGACY', amount: 100, taxAmount: 11, taxAccount: 'VAT' }],
        },
      ],
      fundAccount: 'CASH',
      bankAccount: 'BANK',
      varianceAmount: -20,
      varianceAccount: 'SHORT',
      totalAmount: 931,
      disbursementDate: '2026-12-10',
    });
    expect(entries.map((entry) => entry.kind)).toEqual(['VOUCHER', 'VARIANCE', 'FUNDING']);
    expect(entries.every((entry) => calc.isBalanced(entry.lines))).toBe(true);
    expect(entries.flatMap((entry) => entry.lines).some((line) => line.account === 'POSTED')).toBe(false);
    const preview = calc.reimbursementJournalLines({
      expenses: [{ account: 'LEGACY', amount: 100 }],
      taxes: [{ account: 'VAT', amount: 11 }],
      postedVoucherAmount: 800,
      fundAccount: 'CASH',
      bankAccount: 'BANK',
      varianceAmount: -20,
      varianceAccount: 'SHORT',
      totalAmount: 931,
    });
    expect(calc.isBalanced(preview)).toBe(true);
    expect(preview).toContainEqual({ account: 'CASH', debit: 800, credit: 0 });
  });
});
