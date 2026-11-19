const {
  assertCanApply,
  allocateCreditToItems,
  invoiceAfterCredit,
  splitCreditByAccount,
  receivableCredits,
} = require('../../../src/modules/saleReturn/saleReturn.credit');

const codeOf = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.code || error.message;
  }
};

const ret = { status: 'POSTED', customer: 'c1', creditRemaining: 100 };
const sale = { status: 'SENT', customer: 'c1', remainingAmount: 300 };

describe('assertCanApply', () => {
  test('accepts credit of the same customer on an open invoice', () => {
    expect(codeOf(() => assertCanApply(ret, sale, 60))).toBeNull();
    expect(codeOf(() => assertCanApply(ret, sale, 100))).toBeNull();
  });

  test('only a posted return has credit', () => {
    expect(codeOf(() => assertCanApply({ ...ret, status: 'DRAFT' }, sale, 10))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertCanApply({ ...ret, status: 'VOID' }, sale, 10))).toBe('INVALID_STATUS');
  });

  test('amount must be positive and within the credit left', () => {
    expect(codeOf(() => assertCanApply(ret, sale, 0))).toBe('AMOUNT_INVALID');
    expect(codeOf(() => assertCanApply(ret, sale, -5))).toBe('AMOUNT_INVALID');
    expect(codeOf(() => assertCanApply(ret, sale, 100.01))).toBe('CREDIT_EXCEEDED');
  });

  test('amount cannot exceed what the invoice still owes', () => {
    expect(codeOf(() => assertCanApply({ ...ret, creditRemaining: 500 }, sale, 301))).toBe('INVOICE_EXCEEDED');
  });

  test('the invoice must belong to the same customer', () => {
    expect(codeOf(() => assertCanApply(ret, { ...sale, customer: 'c2' }, 10))).toBe('WRONG_CUSTOMER');
  });

  test('draft, void and paid invoices take no credit', () => {
    ['DRAFT', 'VOID', 'PAID'].forEach((status) => {
      expect(codeOf(() => assertCanApply(ret, { ...sale, status }, 10))).toBe('SALE_NOT_PAYABLE');
    });
    ['SENT', 'PARTIAL_PAID', 'OVERDUE'].forEach((status) => {
      expect(codeOf(() => assertCanApply(ret, { ...sale, status }, 10))).toBeNull();
    });
  });
});

describe('allocateCreditToItems', () => {
  const items = [
    { _id: 'a', amount: 100, paidAmount: 80 },
    { _id: 'b', amount: 200, paidAmount: 0 },
  ];

  test('fills the lines in order by what each still owes', () => {
    expect(allocateCreditToItems(items, 50)).toEqual([
      { saleItem: 'a', amount: 20 },
      { saleItem: 'b', amount: 30 },
    ]);
  });

  test('stops once the amount is placed', () => {
    expect(allocateCreditToItems(items, 15)).toEqual([{ saleItem: 'a', amount: 15 }]);
  });

  test('what no line can take (invoice-level adjustments) goes on the first line', () => {
    expect(allocateCreditToItems([{ _id: 'a', amount: 10, paidAmount: 10 }], 5)).toEqual([{ saleItem: 'a', amount: 5 }]);
  });
});

describe('allocateCreditToItems priority', () => {
  test('lines are filled by payment priority like a cash payment, then by order', () => {
    const items = [
      { _id: 'a', amount: 100, paidAmount: 0, product: { external_code: 'other' } },
      { _id: 'b', amount: 100, paidAmount: 0, product: { external_code: 'water_utility' } },
      { _id: 'c', amount: 100, paidAmount: 0, product: { external_code: 'electric_utility' } },
    ];
    expect(allocateCreditToItems(items, 150)).toEqual([
      { saleItem: 'c', amount: 100 },
      { saleItem: 'b', amount: 50 },
    ]);
  });
});

describe('splitCreditByAccount', () => {
  test('splits by weight per account and the parts add up to the total', () => {
    const parts = splitCreditByAccount(
      [
        { account: 'ar1', weight: 100 },
        { account: 'ar2', weight: 200 },
      ],
      100
    );
    expect(parts).toEqual([
      { account: 'ar1', amount: 33.33 },
      { account: 'ar2', amount: 66.67 },
    ]);
    expect(parts.reduce((t, p) => t + p.amount, 0)).toBeCloseTo(100, 2);
  });

  test('lines of the same account are one part', () => {
    expect(
      splitCreditByAccount(
        [
          { account: 'ar1', weight: 50 },
          { account: 'ar1', weight: 50 },
        ],
        80
      )
    ).toEqual([{ account: 'ar1', amount: 80 }]);
  });

  test('no weight at all goes to the first account', () => {
    expect(
      splitCreditByAccount(
        [
          { account: 'ar1', weight: 0 },
          { account: 'ar2', weight: 0 },
        ],
        10
      )
    ).toEqual([{ account: 'ar1', amount: 10 }]);
  });

  test('honours the precision', () => {
    expect(
      splitCreditByAccount(
        [
          { account: 'a', weight: 1 },
          { account: 'b', weight: 2 },
        ],
        10,
        0
      )
    ).toEqual([
      { account: 'a', amount: 3 },
      { account: 'b', amount: 7 },
    ]);
  });
});

describe('splitCreditByAccount edge cases', () => {
  test('an account with no weight gets no part, and no part is negative', () => {
    const parts = splitCreditByAccount(
      [
        { account: 'a', weight: 1 },
        { account: 'b', weight: 1 },
        { account: 'c', weight: 0 },
      ],
      0.03
    );
    expect(parts.map((p) => p.account)).toEqual(['a', 'b']);
    expect(parts.every((p) => p.amount > 0)).toBe(true);
    expect(parts.reduce((t, p) => t + p.amount, 0)).toBeCloseTo(0.03, 2);
  });

  test('whole amounts: the rest goes to the last account that has weight', () => {
    const parts = splitCreditByAccount(
      [
        { account: 'a', weight: 1 },
        { account: 'b', weight: 1 },
        { account: 'c', weight: 0 },
      ],
      101,
      0
    );
    expect(parts).toEqual([
      { account: 'a', amount: 51 },
      { account: 'b', amount: 50 },
    ]);
  });
});

describe('receivableCredits', () => {
  const items = [{ _id: 'a', accountReceivable: 'ar-b' }, { _id: 'b', accountReceivable: 'ar-a' }, { _id: 'c' }];

  test('credit is booked on the receivable account of the line it was placed on', () => {
    expect(
      receivableCredits(
        items,
        [
          { saleItem: 'b', amount: 70 },
          { saleItem: 'a', amount: 30 },
        ],
        'default'
      )
    ).toEqual([
      { account: 'ar-a', amount: 70 },
      { account: 'ar-b', amount: 30 },
    ]);
  });

  test('lines of one account add up; a line without its own account uses the default', () => {
    expect(
      receivableCredits(
        items,
        [
          { saleItem: 'c', amount: 10 },
          { saleItem: 'c', amount: 5 },
        ],
        'default'
      )
    ).toEqual([{ account: 'default', amount: 15 }]);
  });
});

describe('invoiceAfterCredit', () => {
  const base = { finalAmount: 300, paidAmount: 100, creditAppliedAmount: 0, dueDate: new Date('2030-01-01') };

  test('credit counts as paid and the status follows', () => {
    expect(invoiceAfterCredit(base, 50, 'apply')).toMatchObject({
      paidAmount: 150,
      remainingAmount: 150,
      creditAppliedAmount: 50,
      status: 'PARTIAL_PAID',
    });
    expect(invoiceAfterCredit(base, 200, 'apply')).toMatchObject({ remainingAmount: 0, status: 'PAID' });
  });

  test('undoing it restores the invoice', () => {
    const applied = { ...base, paidAmount: 300, creditAppliedAmount: 200 };
    expect(invoiceAfterCredit(applied, 200, 'undo', { now: new Date('2029-01-01') })).toMatchObject({
      paidAmount: 100,
      remainingAmount: 200,
      creditAppliedAmount: 0,
      status: 'PARTIAL_PAID',
    });
  });

  test('undoing the only payment makes the invoice open again, overdue when past due', () => {
    const only = { finalAmount: 300, paidAmount: 50, creditAppliedAmount: 50, dueDate: new Date('2020-01-01') };
    expect(invoiceAfterCredit(only, 50, 'undo', { now: new Date('2026-01-01') }).status).toBe('OVERDUE');
    expect(
      invoiceAfterCredit({ ...only, dueDate: new Date('2030-01-01') }, 50, 'undo', { now: new Date('2026-01-01') }).status
    ).toBe('SENT');
  });
});
