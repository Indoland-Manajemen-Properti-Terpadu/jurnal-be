const { monthlySchedule, calendarSchedule } = require('../../../src/modules/asset/asset.calculator');

describe('asset depreciation calculator', () => {
  test('straight line spreads cost minus residual evenly over the life', () => {
    const schedule = monthlySchedule('straight_line', 12000, 1200, 1);

    expect(schedule).toHaveLength(12);
    expect(schedule[0]).toBe(900);
    expect(schedule.reduce((sum, amount) => sum + amount, 0)).toBeCloseTo(10800, 2);
  });

  test('the last month absorbs rounding so the total is exact', () => {
    const schedule = monthlySchedule('straight_line', 100, 0, 1);

    expect(schedule.reduce((sum, amount) => sum + amount, 0)).toBeCloseTo(100, 2);
  });

  test('double declining ends at the residual value', () => {
    const rows = calendarSchedule('double_declining', 100000000, 10000000, 4, '2026-01-31');

    expect(rows[0].expense + rows[1].expense).toBeGreaterThan(0);
    expect(rows[rows.length - 1].ending).toBe(10000000);
  });

  test('rows are calendar years and start the month after the start date', () => {
    // bought 10 Mar 2021, 4 years: Apr 2021 .. Mar 2025
    const rows = calendarSchedule('straight_line', 48000, 0, 4, '2021-03-10');

    expect(rows.map((row) => row.year)).toEqual([2021, 2022, 2023, 2024, 2025]);
    expect(rows.map((row) => row.months)).toEqual([9, 12, 12, 12, 3]);
    expect(rows[0].expense).toBe(9000);
    expect(rows[4].ending).toBe(0);
  });

  test('a start in December rolls the first month into the next year', () => {
    const rows = calendarSchedule('straight_line', 1200, 0, 1, '2025-12-15');

    expect(rows.map((row) => [row.year, row.months])).toEqual([[2026, 12]]);
  });

  test('no schedule for non-depreciable assets', () => {
    expect(monthlySchedule('none', 1000, 1000, 5)).toEqual([]);
    expect(monthlySchedule('straight_line', 1000, 0, 0)).toEqual([]);
  });

  test('residual above cost depreciates nothing', () => {
    expect(monthlySchedule('straight_line', 1000, 2000, 2).every((amount) => amount === 0)).toBe(true);
  });
});
