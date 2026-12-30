const { execFileSync } = require('child_process');
const {
  normalizePeriodDates,
  serializePeriodDates,
  buildUpdateActivities,
} = require('../../../src/modules/accountingPeriod/accountingPeriod.rules');
const validations = require('../../../src/modules/accountingPeriod/accountingPeriod.validations');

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

describe('PRO-84: calendar dates survive API/form round trips', () => {
  test.each(['LOCK', 'CLOSE'])('%s responses keep the WIB calendar day and the stored instant', (type) => {
    const stored = { type, ...normalizePeriodDates({ startDate: '2024-01-01', endDate: '2024-01-31' }) };
    const response = serializePeriodDates(stored);
    expect(response.startDate).toBe('2024-01-01T00:00:00.000+07:00');
    expect(response.endDate).toBe('2024-01-31T23:59:59.999+07:00');
    expect(new Date(response.startDate)).toEqual(stored.startDate);
    expect(new Date(response.endDate)).toEqual(stored.endDate);
    expect(stored.startDate.toISOString()).toBe('2023-12-31T17:00:00.000Z');
  });

  test('editing only the end date never shifts the first day or records a false start-date change', () => {
    let stored = normalizePeriodDates({ startDate: '2024-01-01', endDate: '2024-01-31' });
    ['2024-02-29', '2024-03-31', '2024-03-31'].forEach((endDate) => {
      const response = JSON.parse(JSON.stringify(serializePeriodDates(stored)));
      // The current FE takes the calendar portion of the API string for its date input.
      const { value, error } = validations.updatePeriod.body.validate({
        startDate: response.startDate.slice(0, 10),
        endDate,
      });
      expect(error).toBeUndefined();
      const next = normalizePeriodDates(value);
      expect(next.startDate).toEqual(WIB_MIDNIGHT('2024-01-01'));
      const activities = buildUpdateActivities(stored, next, 'user');
      expect(activities.flatMap((entry) => entry.changes).map((change) => change.field)).not.toContain('startDate');
      expect(covers(next, new Date('2023-12-31T23:59:59.999+07:00'))).toBe(false);
      expect(covers(next, WIB_MIDNIGHT('2024-01-01'))).toBe(true);
      stored = next;
    });
  });

  test('audit date changes use WIB too, while event timestamps, actors and other changes stay intact', () => {
    const performedAt = new Date('2026-12-28T06:58:00Z');
    const nameChange = { field: 'name', from: 'Before', to: 'After' };
    const stored = {
      createdAt: performedAt,
      activities: [
        {
          action: 'UPDATE',
          performedBy: { id: 'user', name: 'Tester' },
          performedAt,
          changes: [
            { field: 'startDate', from: WIB_MIDNIGHT('2024-01-01'), to: WIB_MIDNIGHT('2024-01-02') },
            { field: 'endDate', from: null, to: '2024-02-29T16:59:59.999Z' },
            nameChange,
          ],
        },
      ],
    };
    const response = JSON.parse(JSON.stringify(serializePeriodDates(stored)));
    expect(response.activities[0].changes).toEqual([
      { field: 'startDate', from: '2024-01-01T00:00:00.000+07:00', to: '2024-01-02T00:00:00.000+07:00' },
      { field: 'endDate', from: null, to: '2024-02-29T23:59:59.999+07:00' },
      nameChange,
    ]);
    expect(response.activities[0].performedBy).toEqual(stored.activities[0].performedBy);
    expect(response.activities[0].performedAt).toBe(performedAt.toISOString());
    expect(response.createdAt).toBe(performedAt.toISOString());
    expect(stored.activities[0].changes[0].from).toEqual(WIB_MIDNIGHT('2024-01-01'));
  });

  test.each(['UTC', 'Asia/Jakarta', 'Asia/Tokyo', 'America/Los_Angeles'])(
    'request validation preserves date-only inputs when the server runs in %s',
    (timezone) => {
      const script = `
        const { createPeriod } = require(process.argv[1]);
        const { normalizePeriodDates } = require(process.argv[2]);
        const { value, error } = createPeriod.body.validate({
          name: 'RETEST Kunci', type: 'LOCK', startDate: '2024-01-01', endDate: '2024-01-31'
        });
        if (error) throw error;
        const dates = normalizePeriodDates(value);
        process.stdout.write(JSON.stringify({
          start: value.startDate, end: value.endDate,
          storedStart: dates.startDate.toISOString(), storedEnd: dates.endDate.toISOString()
        }));
      `;
      const result = execFileSync(
        process.execPath,
        [
          '-e',
          script,
          require.resolve('../../../src/modules/accountingPeriod/accountingPeriod.validations'),
          require.resolve('../../../src/modules/accountingPeriod/accountingPeriod.rules'),
        ],
        { env: { ...process.env, TZ: timezone }, encoding: 'utf8' }
      );
      expect(JSON.parse(result)).toEqual({
        start: '2024-01-01',
        end: '2024-01-31',
        storedStart: '2023-12-31T17:00:00.000Z',
        storedEnd: '2024-01-31T16:59:59.999Z',
      });
    }
  );
});
