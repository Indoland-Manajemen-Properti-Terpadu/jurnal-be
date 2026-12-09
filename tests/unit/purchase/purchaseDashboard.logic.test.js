const {
  SLA_DAYS,
  timingOf,
  buildActionList,
  buildActionSummary,
  purchaseActionCounts,
  payablesSummary,
  purchaseMonthPeriods,
  purchaseMonthSummary,
} = require('../../../src/modules/purchaseDashboard/purchaseDashboard.logic');

const now = new Date('2026-11-04T10:00:00');

describe('timingOf', () => {
  test('due is since plus the step limit; late counts the days after it', () => {
    const timing = timingOf({ since: '2026-10-01', limit: SLA_DAYS.verify }, now);
    expect(timing.waiting).toBe(34);
    expect(timing.late).toBe(20);
  });

  test('a given due date wins', () => {
    expect(timingOf({ since: '2026-11-01', limit: 2, due: '2026-11-10' }, now).late).toBe(-6);
  });

  test('nothing to time', () => {
    expect(timingOf({}, now)).toEqual({ waiting: null, late: 0, due: null });
  });
});

describe('buildActionList', () => {
  test('late actions first, the latest at the top; the others keep their order', () => {
    const list = buildActionList(
      [
        { key: 'a', since: '2026-11-03', limit: 7 },
        { key: 'b', since: '2026-10-01', limit: 7 },
        { key: 'c', since: '2026-10-20', limit: 7 },
        { key: 'd', since: '2026-11-04', limit: 7 },
      ],
      now
    );
    expect(list.map((i) => i.key)).toEqual(['b', 'c', 'a', 'd']);
    expect(list.map((i) => i.severity)).toEqual(['stale', 'stale', 'ok', 'ok']);
  });
});

describe('buildActionSummary', () => {
  const items = [
    { key: 'order-late', target: { type: 'purchaseOrder', id: '1' }, since: '2026-10-01', limit: 7 },
    { key: 'bill-late', target: { type: 'purchaseBill', id: '2' }, since: '2026-10-20', limit: 7 },
    { key: 'order-new', target: { type: 'purchaseOrder', id: '3' }, since: '2026-11-03', limit: 7 },
  ];

  test('filters items and all counters to the selected document type', () => {
    expect(buildActionSummary(items, now, 'purchaseOrder')).toMatchObject({
      total: 2,
      late: 1,
      bySeverity: { stale: 1, warn: 0, ok: 1 },
      oldest: { key: 'order-late' },
      items: [{ key: 'order-late' }, { key: 'order-new' }],
    });
  });

  test('keeps the global list by default and returns empty counters for a type without actions', () => {
    expect(buildActionSummary(items, now).total).toBe(3);
    expect(buildActionSummary(items, now, 'purchaseReturn')).toEqual({
      total: 0,
      late: 0,
      bySeverity: { stale: 0, warn: 0, ok: 0 },
      oldest: null,
      items: [],
    });
  });

  test('shows the nearest due action once for a PO with DP and direct billing pending', () => {
    const order = { type: 'purchaseOrder', id: '6b17d84b42a2470c0b9ceda8' };
    const result = buildActionSummary(
      [
        { key: 'fo-order', target: order, since: '2026-12-08', limit: 7 },
        { key: 'd-order', target: order, since: '2026-12-08', limit: 5 },
        { key: 'bill-same-id', target: { type: 'purchaseBill', id: order.id }, since: '2026-12-08', limit: 7 },
      ],
      new Date('2026-12-09T10:00:00Z')
    );
    expect(result.items.map(({ key }) => key)).toEqual(['d-order', 'bill-same-id']);
    expect(result).toMatchObject({ total: 2, late: 0, bySeverity: { stale: 0, warn: 0, ok: 2 }, oldest: null });
  });

  test('prefers an overdue action for the same document and recalculates severity counts', () => {
    const target = { type: 'purchaseRequest', id: '1' };
    const result = buildActionSummary(
      [
        { key: 'future', target, due: '2026-11-10' },
        { key: 'overdue', target, due: '2026-10-25' },
      ],
      now,
      'purchaseRequest'
    );
    expect(result.items.map(({ key }) => key)).toEqual(['overdue']);
    expect(result).toMatchObject({
      total: 1,
      late: 1,
      bySeverity: { stale: 1, warn: 0, ok: 0 },
      oldest: { key: 'overdue' },
    });
  });
});

describe('purchaseActionCounts', () => {
  test('groups the same document types used by each purchasing list action dialog', () => {
    const counts = purchaseActionCounts([
      { target: { type: 'purchaseRequest', id: 'request-1' } },
      { target: { type: 'purchaseOrder', id: 'order-1' } },
      { target: { type: 'purchaseOrder', id: 'order-2' } },
      { target: { type: 'goodsReceipt', id: 'receipt-1' } },
      { target: { type: 'purchaseBill', id: 'bill-1' } },
      { target: { type: 'paymentRequest', id: 'request-2' } },
      { target: { type: 'expense', id: 'expense-1' } },
      { target: { type: 'purchasePayment', id: 'payment-1' } },
      { target: { type: 'purchaseReturn', id: 'return-1' } },
    ]);

    expect(counts).toEqual({ requests: 1, orders: 2, receipts: 1, bills: 1, payments: 1 });
    expect(Object.values(counts).reduce((total, count) => total + count, 0)).toBe(6);
  });

  test('returns zero counts when no purchase list actions exist', () => {
    expect(purchaseActionCounts([])).toEqual({ requests: 0, orders: 0, receipts: 0, bills: 0, payments: 0 });
  });
});

describe('payablesSummary', () => {
  const bills = [
    { remainingAmount: 9768000, dueDate: '2026-11-20' },
    { remainingAmount: 5000000, dueDate: '2026-10-25' },
    { remainingAmount: 4265000.555, dueDate: '2026-10-20' },
    { remainingAmount: 0, dueDate: '2026-01-01' },
  ];

  test('total, overdue and aging buckets', () => {
    const summary = payablesSummary(bills, now, 2);
    expect(summary.total).toBe(19033000.56);
    expect(summary.overdue).toBe(9265000.56);
    expect(summary.overduePercent).toBe(49);
    expect(summary.billCount).toBe(3);
    expect(summary.aging.find((b) => b.key === 'current').amount).toBe(9768000);
    expect(summary.aging.find((b) => b.key === 'days1to30').amount).toBe(9265000.56);
  });

  test('rounds to the site precision from the raw sum', () => {
    expect(payablesSummary(bills, now, 0).total).toBe(19033001);
  });
});

test('due today and the next seven Jakarta calendar days are separated from overdue and later bills', () => {
  const summary = payablesSummary(
    [
      { vendor: 'a', remainingAmount: 50, dueDate: '2026-11-04T16:59:59Z' },
      { vendor: 'b', remainingAmount: 20, dueDate: '2026-11-04T17:00:00Z' },
      { vendor: 'b', remainingAmount: 10, dueDate: '2026-11-12T16:59:59Z' },
      { vendor: 'a', remainingAmount: 5, dueDate: '2026-11-12T17:00:00Z' },
    ],
    new Date('2026-11-04T17:00:00Z'),
    2,
    new Map([
      ['a', 'Vendor A'],
      ['b', 'Vendor B'],
    ])
  );

  expect(summary.due.overdue).toMatchObject({ amount: 50, billCount: 1 });
  expect(summary.due.dueWithin7Days).toMatchObject({
    amount: 30,
    billCount: 2,
    nearestDueDate: new Date('2026-11-04T17:00:00Z'),
  });
  expect(summary.due.dueAfter7Days).toMatchObject({ amount: 5, billCount: 1 });
  expect(summary.topVendors[0]).toMatchObject({ vendor: { id: 'a', name: 'Vendor A' }, amount: 55, billCount: 2 });
});

test('month comparison caps the prior month at its last day and omits DP from DPP', () => {
  const periods = purchaseMonthPeriods(new Date('2026-03-31T01:00:00Z'));
  const summary = purchaseMonthSummary(
    [
      { transactionDate: new Date('2026-02-28T16:59:59Z'), items: [{ amount: 100 }] },
      {
        transactionDate: new Date('2026-02-28T17:00:00Z'),
        items: [
          { amount: 60, discountAmount: 20, freightAmount: 10 },
          { amount: 20, advanceCost: 20 },
        ],
      },
    ],
    periods,
    2
  );
  expect(summary.previousComparable.endDate.toISOString()).toBe('2026-02-28T16:59:59.999Z');
  expect(summary).toMatchObject({
    current: { amount: 50 },
    previousComparable: { amount: 100 },
    previousMonth: { amount: 100 },
    percentOfPreviousMonth: 50,
  });
});
