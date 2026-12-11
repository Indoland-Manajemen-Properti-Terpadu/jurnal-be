const { jakartaMonthRange } = require('../../../src/modules/salePayment/salePayment.summary');

describe('jakartaMonthRange', () => {
  test('covers the Jakarta calendar month of the given moment', () => {
    const { start, end } = jakartaMonthRange(new Date('2026-11-18T03:00:00Z'));
    // 1 Nov 00:00 WIB .. 30 Nov 23:59:59.999 WIB
    expect(start.toISOString()).toBe('2026-10-31T17:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T16:59:59.999Z');
  });

  test('rolls over at midnight Jakarta, not at midnight UTC', () => {
    const lastOfOctober = jakartaMonthRange(new Date('2026-10-31T16:59:00Z'));
    expect(lastOfOctober.start.toISOString()).toBe('2026-09-30T17:00:00.000Z');
    expect(lastOfOctober.end.toISOString()).toBe('2026-10-31T16:59:59.999Z');
    const firstOfNovember = jakartaMonthRange(new Date('2026-10-31T17:00:00Z'));
    expect(firstOfNovember.start.toISOString()).toBe('2026-10-31T17:00:00.000Z');
  });

  test('a date-only payment date (midnight UTC) falls inside its own month', () => {
    const { start, end } = jakartaMonthRange(new Date('2026-11-18T03:00:00Z'));
    [new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T00:00:00Z')].forEach((paymentDate) => {
      expect(paymentDate >= start && paymentDate <= end).toBe(true);
    });
    expect(new Date('2026-12-01T00:00:00Z') <= end).toBe(false);
    expect(new Date('2026-10-31T00:00:00Z') >= start).toBe(false);
  });

  test('a leap February has 29 days', () => {
    const { start, end } = jakartaMonthRange(new Date('2028-02-10T03:00:00Z'));
    expect(start.toISOString()).toBe('2028-01-31T17:00:00.000Z');
    expect(end.toISOString()).toBe('2028-02-29T16:59:59.999Z');
  });
});
