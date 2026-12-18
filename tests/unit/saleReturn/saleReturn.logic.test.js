const { RETURN_STATUS: S, RETURN_ACTION: A, SETTLEMENT } = require('../../../src/modules/saleReturn/saleReturn.constant');
const {
  calculateReturn,
  splitSettlement,
  getDisplayStatus,
  assertTransition,
  tabFilter,
  summarize,
  linesWithoutJournal,
} = require('../../../src/modules/saleReturn/saleReturn.logic');

const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code || e.message;
  }
  return null;
};

const item = (extra = {}) => ({
  _id: 'i1',
  quantity: 4,
  amount: 1000,
  discountAmount: 100,
  taxAmount: 99,
  withholdingAmount: 20,
  returnedQty: 0,
  ...extra,
});

describe('calculateReturn', () => {
  test('returning a whole line takes back all of its amounts', () => {
    const r = calculateReturn({ items: [item()] }, [{ saleItem: 'i1', quantity: 4 }]);
    expect(r.items[0]).toMatchObject({
      saleItem: 'i1',
      quantity: 4,
      amount: 1000,
      discountAmount: 100,
      taxAmount: 99,
      withholdingAmount: 20,
    });
    expect(r).toMatchObject({
      amount: 1000,
      discountAmount: 100,
      net: 900,
      taxAmount: 99,
      withholdingAmount: 20,
      finalAmount: 979,
    });
  });

  test('a part of a line takes back the same part of every amount', () => {
    const r = calculateReturn({ items: [item()] }, [{ saleItem: 'i1', quantity: 1 }]);
    expect(r.items[0]).toMatchObject({ amount: 250, discountAmount: 25, taxAmount: 24.75, withholdingAmount: 5 });
    expect(r.finalAmount).toBe(244.75);
  });

  test('a partial return reverses every configured tax proportionally', () => {
    const line = item({
      amount: 400,
      discountAmount: 0,
      taxAmount: 44,
      withholdingAmount: 8,
      taxBreakdown: [
        { tax: 'vat', name: 'PPN 11%', effect: 'add', rate: 0.11, amount: 44 },
        { tax: 'withheld', name: 'PPh 23', effect: 'deduct', rate: 0.02, amount: 8 },
      ],
    });
    const result = calculateReturn({ items: [line] }, [{ saleItem: 'i1', quantity: 1 }]);
    expect(result.items[0].taxBreakdown.map((tax) => tax.amount)).toEqual([11, 2]);
    expect(result.taxBreakdown.map((tax) => tax.amount)).toEqual([11, 2]);
    expect(result.finalAmount).toBe(109);
  });

  test('returns in parts add up to the invoice line exactly', () => {
    const line = { quantity: 3, amount: 100, discountAmount: 10, taxAmount: 9.9, withholdingAmount: 2 };
    const first = calculateReturn({ items: [item({ ...line })] }, [{ saleItem: 'i1', quantity: 1 }]);
    const second = calculateReturn({ items: [item({ ...line, returnedQty: 1 })] }, [{ saleItem: 'i1', quantity: 2 }]);
    expect(first.items[0].amount).toBe(33.33);
    expect(second.items[0].amount).toBe(66.67);
    expect(first.items[0].amount + second.items[0].amount).toBeCloseTo(100, 10);
    expect(first.items[0].taxAmount + second.items[0].taxAmount).toBeCloseTo(9.9, 10);
    expect(first.items[0].withholdingAmount + second.items[0].withholdingAmount).toBeCloseTo(2, 10);
  });

  test('uses the precision of the site', () => {
    const r = calculateReturn(
      { items: [item({ quantity: 3, amount: 100, discountAmount: 0, taxAmount: 0, withholdingAmount: 0 })] },
      [{ saleItem: 'i1', quantity: 1 }],
      0
    );
    expect(r.items[0].amount).toBe(33);
  });

  test('more than is left to return is refused with OVER_RETURN', () => {
    expect(codeOf(() => calculateReturn({ items: [item()] }, [{ saleItem: 'i1', quantity: 5 }]))).toBe('OVER_RETURN');
    expect(codeOf(() => calculateReturn({ items: [item({ returnedQty: 3 })] }, [{ saleItem: 'i1', quantity: 2 }]))).toBe(
      'OVER_RETURN'
    );
  });

  test('an item that is not on the invoice is UNKNOWN_ITEM and a repeated item is DUPLICATE_ITEM', () => {
    expect(codeOf(() => calculateReturn({ items: [item()] }, [{ saleItem: 'zzz', quantity: 1 }]))).toBe('UNKNOWN_ITEM');
    expect(
      codeOf(() =>
        calculateReturn({ items: [item()] }, [
          { saleItem: 'i1', quantity: 1 },
          { saleItem: 'i1', quantity: 1 },
        ])
      )
    ).toBe('DUPLICATE_ITEM');
  });

  test('a line without discount, tax or withholding works', () => {
    const r = calculateReturn({ items: [{ _id: 'i1', quantity: 2, amount: 500 }] }, [{ saleItem: 'i1', quantity: 2 }]);
    expect(r).toMatchObject({ amount: 500, discountAmount: 0, taxAmount: 0, withholdingAmount: 0, finalAmount: 500 });
  });
});

describe('splitSettlement', () => {
  test('REDUCE_INVOICE takes off what the invoice still owes and the rest becomes credit', () => {
    expect(splitSettlement({ finalAmount: 600, remaining: 1000, settlement: SETTLEMENT.REDUCE_INVOICE })).toEqual({
      applied: 600,
      credit: 0,
    });
    expect(splitSettlement({ finalAmount: 1500, remaining: 1000, settlement: SETTLEMENT.REDUCE_INVOICE })).toEqual({
      applied: 1000,
      credit: 500,
    });
  });

  test('an invoice that is paid in full takes nothing off: it all becomes credit', () => {
    expect(splitSettlement({ finalAmount: 300, remaining: 0, settlement: SETTLEMENT.REDUCE_INVOICE })).toEqual({
      applied: 0,
      credit: 300,
    });
    expect(splitSettlement({ finalAmount: 300, remaining: -5, settlement: SETTLEMENT.REDUCE_INVOICE })).toEqual({
      applied: 0,
      credit: 300,
    });
  });

  test('CUSTOMER_CREDIT turns the whole return into credit', () => {
    expect(splitSettlement({ finalAmount: 300, remaining: 1000, settlement: SETTLEMENT.CUSTOMER_CREDIT })).toEqual({
      applied: 0,
      credit: 300,
    });
  });

  test('applied and credit add up to the amount, also with cents', () => {
    const { applied, credit } = splitSettlement({
      finalAmount: 100.1,
      remaining: 33.33,
      settlement: SETTLEMENT.REDUCE_INVOICE,
    });
    expect(applied + credit).toBeCloseTo(100.1, 10);
  });
});

describe('getDisplayStatus', () => {
  test('maps the stored status and the credit left to what users see', () => {
    expect(getDisplayStatus({ status: S.DRAFT })).toBe('DRAFT');
    expect(getDisplayStatus({ status: S.VOID })).toBe('VOID');
    expect(getDisplayStatus({ status: S.POSTED, creditRemaining: 100 })).toBe('ISSUED');
    expect(getDisplayStatus({ status: S.POSTED, creditRemaining: 0 })).toBe('COMPLETED');
    expect(getDisplayStatus({ status: S.POSTED })).toBe('COMPLETED');
  });
});

describe('assertTransition', () => {
  test('edit drafts or rejected returns and post only from pending approval', () => {
    expect(codeOf(() => assertTransition({ status: S.DRAFT }, A.UPDATE))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.DRAFT }, A.POST))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.PENDING_APPROVAL }, A.POST))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.REJECTED }, A.UPDATE))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.PENDING_APPROVAL }, A.UPDATE))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.POSTED }, A.UPDATE))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.POSTED }, A.POST))).toBe('INVALID_STATUS');
  });

  test('void only from POSTED: a draft is deleted instead', () => {
    expect(codeOf(() => assertTransition({ status: S.DRAFT }, A.VOID))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.POSTED, creditUsed: 0 }, A.VOID))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.VOID }, A.VOID))).toBe('INVALID_STATUS');
  });

  test('delete only a DRAFT', () => {
    expect(codeOf(() => assertTransition({ status: S.DRAFT }, A.DELETE))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.POSTED }, A.DELETE))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.VOID }, A.DELETE))).toBe('INVALID_STATUS');
  });

  test('a posted return whose credit was used cannot be voided', () => {
    expect(codeOf(() => assertTransition({ status: S.POSTED, creditUsed: 50 }, A.VOID))).toBe('CREDIT_USED');
  });

  test('refund only a posted return with credit left', () => {
    expect(codeOf(() => assertTransition({ status: S.POSTED, creditRemaining: 50 }, A.REFUND))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.POSTED, creditRemaining: 0 }, A.REFUND))).toBe('NO_CREDIT');
    expect(codeOf(() => assertTransition({ status: S.DRAFT, creditRemaining: 50 }, A.REFUND))).toBe('INVALID_STATUS');
    expect(codeOf(() => assertTransition({ status: S.VOID, creditRemaining: 50 }, A.REFUND))).toBe('INVALID_STATUS');
  });

  test('undo a refund only when one was made', () => {
    expect(codeOf(() => assertTransition({ status: S.POSTED, refundJournal: 'j1' }, A.UNREFUND))).toBeNull();
    expect(codeOf(() => assertTransition({ status: S.POSTED, refundJournal: null }, A.UNREFUND))).toBe('NOT_REFUNDED');
    expect(codeOf(() => assertTransition({ status: S.VOID, refundJournal: 'j1' }, A.UNREFUND))).toBe('INVALID_STATUS');
  });
});

describe('tabFilter', () => {
  test('one filter per tab', () => {
    expect(tabFilter('draft')).toEqual({ status: S.DRAFT });
    expect(tabFilter('issued')).toEqual({
      status: S.POSTED,
      $or: [{ creditRemaining: { $gt: 0 } }, { refundHeld: { $gt: 0 } }],
    });
    expect(tabFilter('completed')).toEqual({
      status: S.POSTED,
      creditRemaining: { $not: { $gt: 0 } },
      refundHeld: { $not: { $gt: 0 } },
    });
    expect(tabFilter('cancelled')).toEqual({ status: S.VOID });
  });

  test('unknown tab throws', () => {
    expect(() => tabFilter('nope')).toThrow();
  });
});

describe('summarize', () => {
  const now = new Date('2026-11-18T03:00:00Z');
  const row = (status, finalAmount, creditRemaining, transactionDate = '2026-11-10T00:00:00Z') => ({
    status,
    finalAmount,
    creditRemaining,
    transactionDate: new Date(transactionDate),
  });

  test('splits this month, credit, waiting and the tab counts', () => {
    const s = summarize(
      [
        row(S.DRAFT, 50, 0),
        row(S.DRAFT, 25, 0),
        row(S.PENDING_APPROVAL, 70, 0),
        row(S.REJECTED, 90, 0),
        row(S.POSTED, 300, 100),
        row(S.POSTED, 200, 0),
        row(S.POSTED, 1000, 0, '2026-10-05T00:00:00Z'),
        row(S.VOID, 999, 0),
      ],
      now
    );
    expect(s.thisMonth).toEqual({ amount: 500, count: 2 });
    expect(s.credit).toEqual({ amount: 100, count: 1 });
    expect(s.waiting).toEqual({ amount: 70, count: 1 });
    expect(s.counts).toEqual({ draft: 2, pending: 1, rejected: 1, issued: 1, completed: 2, cancelled: 1 });
  });

  test('is all zero for no returns', () => {
    expect(summarize([], now)).toEqual({
      thisMonth: { amount: 0, count: 0 },
      credit: { amount: 0, count: 0 },
      waiting: { amount: 0, count: 0 },
      counts: { draft: 0, pending: 0, rejected: 0, issued: 0, completed: 0, cancelled: 0 },
    });
  });
});

describe('linesWithoutJournal', () => {
  const sale = {
    items: [
      { _id: 'a', amount: 10, journalTransaction: 'j1' },
      { _id: 'b', amount: 10, journalTransaction: null },
      { _id: 'c', amount: 10 },
    ],
  };

  test('returned lines whose invoice line has no journal', () => {
    expect(linesWithoutJournal(sale, [{ saleItem: 'a' }, { saleItem: 'b' }, { saleItem: 'c' }])).toEqual(['b', 'c']);
  });

  test('none when every returned line has its journal', () => {
    expect(linesWithoutJournal(sale, [{ saleItem: 'a' }])).toEqual([]);
  });

  test('a line worth nothing made no journal and is not reported', () => {
    const free = { items: [{ _id: 'f', amount: 0, taxAmount: 0, journalTransaction: null }] };
    expect(linesWithoutJournal(free, [{ saleItem: 'f' }])).toEqual([]);
  });

  test('a line that is not on the invoice is not reported here', () => {
    expect(linesWithoutJournal(sale, [{ saleItem: 'zzz' }])).toEqual([]);
  });
});
