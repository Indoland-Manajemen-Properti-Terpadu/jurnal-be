const {
  calculateExpense,
  buildExpenseJournalLines,
  buildExpensePaymentJournalLines,
  expenseRemaining,
  expenseStatusAfterPayment,
  isOverdue,
} = require('../../../src/modules/expense/expense.calc');
const { EXPENSE_STATUS } = require('../../../src/modules/expense/expense.constant');

const sum = (lines, side) => lines.reduce((acc, l) => acc + l[side], 0);

describe('calculateExpense', () => {
  it('adds the tax on top and takes deductions from what is paid', () => {
    const result = calculateExpense({
      lines: [{ amount: 1000000, taxRate: 11 }, { amount: 500000 }],
      deductions: [{ amount: 200000 }],
    });
    expect(result).toMatchObject({
      subtotal: 1500000,
      taxAmount: 110000,
      totalAmount: 1610000,
      deductionAmount: 200000,
      netAmount: 1410000,
    });
  });

  it('rounds to the precision of the site, not always 2', () => {
    const zero = calculateExpense({ lines: [{ amount: 1001, taxRate: 11 }] }, 0);
    expect(zero.taxAmount).toBe(110);
    expect(zero.totalAmount).toBe(1111);
    const four = calculateExpense({ lines: [{ amount: 0.3333, taxRate: 11 }] }, 4);
    expect(four.taxAmount).toBe(0.0367);
  });

  it('refuses deductions that are not less than the total', () => {
    expect(() => calculateExpense({ lines: [{ amount: 100 }], deductions: [{ amount: 100 }] })).toThrow('Potongan');
  });
});

describe('buildExpenseJournalLines', () => {
  it('posts the example of a salary paid less a cash advance', () => {
    const lines = buildExpenseJournalLines({
      lines: [{ expenseAccount: 'salary', amount: 6000000, taxAmount: 0 }],
      deductions: [{ account: 'employeeReceivable', amount: 500000 }],
      creditAccount: 'bank',
      netAmount: 5500000,
      description: 'Gaji',
    });
    expect(lines).toEqual([
      { account: 'salary', description: 'Gaji', debit: 6000000, credit: 0 },
      { account: 'employeeReceivable', description: 'Gaji', debit: 0, credit: 500000 },
      { account: 'bank', description: 'Gaji', debit: 0, credit: 5500000 },
    ]);
  });

  it('posts tax to the purchase tax account and merges lines of one account', () => {
    const lines = buildExpenseJournalLines({
      lines: [
        { expenseAccount: 'office', taxAccount: 'vat', amount: 100, taxAmount: 11 },
        { expenseAccount: 'office', taxAccount: 'vat', amount: 50, taxAmount: 5.5 },
      ],
      creditAccount: 'payable',
      netAmount: 166.5,
      description: 'x',
    });
    expect(lines).toHaveLength(3);
    expect(lines.find((l) => l.account === 'office').debit).toBe(150);
    expect(lines.find((l) => l.account === 'vat').debit).toBe(16.5);
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  it('throws when it does not balance or an account is missing', () => {
    expect(() =>
      buildExpenseJournalLines({
        lines: [{ expenseAccount: 'a', amount: 100, taxAmount: 0 }],
        creditAccount: 'b',
        netAmount: 90,
        description: 'x',
      })
    ).toThrow('tidak seimbang');
    expect(() =>
      buildExpenseJournalLines({
        lines: [{ expenseAccount: 'a', amount: 100 }],
        creditAccount: null,
        netAmount: 100,
        description: 'x',
      })
    ).toThrow('belum ditentukan');
  });
});

describe('payment of an unpaid expense', () => {
  it('debits payable and credits the cash/bank account', () => {
    expect(
      buildExpensePaymentJournalLines({ payableAccount: 'ap', depositAccount: 'bank', amount: 150, description: 'p' })
    ).toEqual([
      { account: 'ap', description: 'p', debit: 150, credit: 0 },
      { account: 'bank', description: 'p', debit: 0, credit: 150 },
    ]);
  });

  it('goes UNPAID -> PARTIAL -> PAID and back when a payment is voided', () => {
    const expense = { netAmount: 250, paidAmount: 0 };
    expect(expenseStatusAfterPayment(expense)).toBe(EXPENSE_STATUS.UNPAID);
    expense.paidAmount = 150;
    expect(expenseStatusAfterPayment(expense)).toBe(EXPENSE_STATUS.PARTIAL);
    expect(expenseRemaining(expense)).toBe(100);
    expense.paidAmount = 250;
    expect(expenseStatusAfterPayment(expense)).toBe(EXPENSE_STATUS.PAID);
    expense.paidAmount = 0;
    expect(expenseStatusAfterPayment(expense)).toBe(EXPENSE_STATUS.UNPAID);
  });
});

describe('isOverdue', () => {
  const today = new Date('2026-04-25T10:00:00');
  it('is true only for an unpaid expense past its due date', () => {
    expect(isOverdue({ dueDate: '2026-01-31', status: EXPENSE_STATUS.UNPAID }, today)).toBe(true);
    expect(isOverdue({ dueDate: '2026-04-25', status: EXPENSE_STATUS.UNPAID }, today)).toBe(false);
    expect(isOverdue({ dueDate: '2026-01-31', status: EXPENSE_STATUS.PAID }, today)).toBe(false);
    expect(isOverdue({ dueDate: null, status: EXPENSE_STATUS.UNPAID }, today)).toBe(false);
  });
});
