const { resolveComparison, defaultStartDate } = require('../../../src/modules/balanceSheet/balanceSheet.compare');

const ymd = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const range = (r) => [ymd(r.startDate), ymd(r.endDate)];
const base = (startDate, endDate) => ({
  startDate: new Date(`${startDate}T00:00:00`),
  endDate: new Date(`${endDate}T00:00:00`),
});

describe('resolveComparison', () => {
  test('no comparison by default', () => {
    expect(resolveComparison({ ...base('2026-10-01', '2026-10-31') })).toBeNull();
    expect(resolveComparison({ mode: 'none', ...base('2026-10-01', '2026-10-31') })).toBeNull();
  });

  test('previous year keeps the same days', () => {
    const r = resolveComparison({ mode: 'previous_year', ...base('2026-10-01', '2026-10-31') });
    expect(range(r)).toEqual(['2025-10-01', '2025-10-31']);
  });

  test('previous year of a month end follows the leap year', () => {
    expect(range(resolveComparison({ mode: 'previous_year', ...base('2025-02-01', '2025-02-28') }))).toEqual([
      '2024-02-01',
      '2024-02-29',
    ]);
    expect(range(resolveComparison({ mode: 'previous_year', ...base('2024-02-01', '2024-02-29') }))).toEqual([
      '2023-02-01',
      '2023-02-28',
    ]);
  });

  test('previous period of a month is the month before (Oct -> Sep)', () => {
    expect(range(resolveComparison({ mode: 'previous_period', ...base('2026-10-01', '2026-10-31') }))).toEqual([
      '2026-09-01',
      '2026-09-30',
    ]);
    expect(range(resolveComparison({ mode: 'previous_period', ...base('2026-03-01', '2026-03-31') }))).toEqual([
      '2026-02-01',
      '2026-02-28',
    ]);
  });

  test('previous period of several whole months shifts by as many months', () => {
    expect(range(resolveComparison({ mode: 'previous_period', ...base('2026-07-01', '2026-09-30') }))).toEqual([
      '2026-04-01',
      '2026-06-30',
    ]);
    expect(range(resolveComparison({ mode: 'previous_period', ...base('2026-01-01', '2026-12-31') }))).toEqual([
      '2025-01-01',
      '2025-12-31',
    ]);
  });

  test('previous period of other ranges shifts by the number of days', () => {
    expect(range(resolveComparison({ mode: 'previous_period', ...base('2026-10-10', '2026-10-19') }))).toEqual([
      '2026-09-30',
      '2026-10-09',
    ]);
  });

  test('custom needs both dates and a sane order', () => {
    const r = resolveComparison({
      mode: 'custom',
      ...base('2026-10-01', '2026-10-31'),
      compareStartDate: '2026-01-01',
      compareEndDate: '2026-03-31',
    });
    expect(range(r)).toEqual(['2026-01-01', '2026-03-31']);
    expect(() =>
      resolveComparison({ mode: 'custom', ...base('2026-10-01', '2026-10-31'), compareEndDate: '2026-03-31' })
    ).toThrow();
    expect(() =>
      resolveComparison({
        mode: 'custom',
        ...base('2026-10-01', '2026-10-31'),
        compareStartDate: '2026-04-01',
        compareEndDate: '2026-03-31',
      })
    ).toThrow();
  });

  test('unknown mode is rejected', () => {
    expect(() => resolveComparison({ mode: 'next_year', ...base('2026-10-01', '2026-10-31') })).toThrow();
  });

  test('the period starts on the first day of the month by default', () => {
    expect(ymd(defaultStartDate('2026-10-17'))).toBe('2026-10-01');
  });
});
