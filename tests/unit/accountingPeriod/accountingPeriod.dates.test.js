const { normalizePeriodDates } = require('../../../src/modules/accountingPeriod/accountingPeriod.rules');

// what a period request looks like after parsing: the start of a Jakarta day, or a UTC midnight
const WIB_MIDNIGHT = (day) => new Date(`${day}T00:00:00+07:00`);
const UTC_MIDNIGHT = (day) => new Date(`${day}T00:00:00Z`);

// the lock check compares a transaction date with the period as plain instants
const covers = ({ startDate, endDate }, date) => startDate <= date && endDate >= date;

describe('normalizePeriodDates', () => {
  const period = normalizePeriodDates({ startDate: WIB_MIDNIGHT('2026-11-25'), endDate: WIB_MIDNIGHT('2026-11-26') });

  test('starts at the first moment of the first day and ends at the last moment of the last day (Jakarta)', () => {
    expect(period.startDate.toISOString()).toBe('2026-11-24T17:00:00.000Z');
    expect(period.endDate.toISOString()).toBe('2026-11-26T16:59:59.999Z');
  });

  test('locks every day of the period, the last one included', () => {
    expect(covers(period, UTC_MIDNIGHT('2026-11-25'))).toBe(true);
    expect(covers(period, UTC_MIDNIGHT('2026-11-26'))).toBe(true);
    expect(covers(period, new Date('2026-11-26T10:00:00+07:00'))).toBe(true);
    expect(covers(period, new Date('2026-11-26T23:59:00+07:00'))).toBe(true);
  });

  test('leaves the days around it open', () => {
    expect(covers(period, UTC_MIDNIGHT('2026-11-24'))).toBe(false);
    expect(covers(period, new Date('2026-11-24T23:59:00+07:00'))).toBe(false);
    expect(covers(period, UTC_MIDNIGHT('2026-11-27'))).toBe(false);
    expect(covers(period, new Date('2026-11-27T00:00:00+07:00'))).toBe(false);
  });

  test('a one day period locks that day (it used to lock nothing)', () => {
    const day = normalizePeriodDates({ startDate: WIB_MIDNIGHT('2026-11-18'), endDate: WIB_MIDNIGHT('2026-11-18') });
    expect(covers(day, UTC_MIDNIGHT('2026-11-18'))).toBe(true);
    expect(covers(day, UTC_MIDNIGHT('2026-11-19'))).toBe(false);
  });

  test('a UTC midnight input gives the same days', () => {
    const fromUtc = normalizePeriodDates({ startDate: UTC_MIDNIGHT('2026-11-25'), endDate: UTC_MIDNIGHT('2026-11-26') });
    expect(fromUtc).toEqual(period);
  });

  test('is idempotent, so stored periods can be normalized again', () => {
    expect(normalizePeriodDates(period)).toEqual(period);
  });

  test('returns only the dates it is given (an update may change one of them)', () => {
    expect(Object.keys(normalizePeriodDates({ endDate: WIB_MIDNIGHT('2026-11-26') }))).toEqual(['endDate']);
    expect(normalizePeriodDates({ name: 'x' })).toEqual({});
  });
});
