const {
  SLA_DAYS,
  timingOf,
  buildActionList,
  payablesSummary,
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
