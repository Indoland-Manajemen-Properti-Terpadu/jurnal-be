const { jakartaToday, addDays } = require('../../../src/modules/saleQuote/saleQuote.logic');

describe('jakartaToday', () => {
  // The forms send a date as `YYYY-MM-DD`, which is stored as midnight UTC of that day; documents the API makes
  // itself must use the same convention or the edit form loads them one day early.
  test('is midnight UTC of the Jakarta calendar day', () => {
    expect(jakartaToday(new Date('2026-11-18T03:00:00Z')).toISOString()).toBe('2026-11-18T00:00:00.000Z');
  });

  test('rolls over at midnight Jakarta (17:00 UTC), not at midnight UTC', () => {
    expect(jakartaToday(new Date('2026-11-17T16:59:00Z')).toISOString()).toBe('2026-11-17T00:00:00.000Z');
    expect(jakartaToday(new Date('2026-11-17T17:00:00Z')).toISOString()).toBe('2026-11-18T00:00:00.000Z');
  });
});

describe('addDays', () => {
  test('adds calendar days to a date-only value', () => {
    expect(addDays(new Date('2026-11-18T00:00:00Z'), 14).toISOString()).toBe('2026-12-02T00:00:00.000Z');
  });

  test('crosses a month and a year end', () => {
    expect(addDays(new Date('2026-12-30T00:00:00Z'), 3).toISOString()).toBe('2027-01-02T00:00:00.000Z');
  });

  test('zero days is the same day', () => {
    expect(addDays(new Date('2026-11-18T00:00:00Z'), 0).toISOString()).toBe('2026-11-18T00:00:00.000Z');
  });
});
