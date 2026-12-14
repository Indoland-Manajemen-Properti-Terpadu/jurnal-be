const { balancesOf, isOverdue, settlementSplit, assertCloseable } = require('../../../src/modules/cashAdvance/cashAdvance.calc');

describe('Cash Advance balances and settlement', () => {
  test('separates unspent cash from unpaid employee reimbursement', () => {
    expect(
      balancesOf({
        disbursedAmount: 1000,
        usedAmount: 650,
        refundedAmount: 100,
        reimbursementDueAmount: 300,
        reimbursedAmount: 50,
      })
    ).toEqual({ cashOutstanding: 250, reimbursementOutstanding: 250 });
  });

  test('settles only the funds available and tracks the remaining amount as employee payable', () => {
    expect(settlementSplit(425.75, 300)).toEqual({ usedAmount: 300, reimbursementAmount: 125.75 });
    expect(settlementSplit(80, 300)).toEqual({ usedAmount: 80, reimbursementAmount: 0 });
  });

  test('marks an advance overdue only while a cash or reimbursement balance remains', () => {
    const due = { dueDate: '2026-01-01', disbursedAmount: 100, usedAmount: 0, refundedAmount: 0 };
    expect(isOverdue(due, new Date('2026-02-01T12:00:00Z'))).toBe(true);
    expect(isOverdue({ ...due, refundedAmount: 100 }, new Date('2026-02-01T12:00:00Z'))).toBe(false);
  });

  test('prevents closing while expenses or either settlement balance remains', () => {
    const advance = { disbursedAmount: 500, usedAmount: 400, refundedAmount: 0, reimbursementDueAmount: 40, reimbursedAmount: 0 };
    expect(assertCloseable({ advance, hasOpenExpenses: false })).toMatchObject({ ok: false, reason: expect.stringContaining('dikembalikan') });
    expect(assertCloseable({ advance: { ...advance, refundedAmount: 100 }, hasOpenExpenses: true })).toMatchObject({ ok: false, reason: expect.stringContaining('biaya') });
    expect(assertCloseable({ advance: { ...advance, refundedAmount: 100, reimbursedAmount: 40 }, hasOpenExpenses: false })).toEqual({ ok: true, reason: '' });
  });
});
