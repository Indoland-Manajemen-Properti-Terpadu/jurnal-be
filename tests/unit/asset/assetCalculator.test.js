const {
  monthlySchedule,
  remainingMonthlySchedule,
  calendarSchedule,
  disposalFigures,
} = require('../../../src/modules/asset/asset.calculator');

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

  test('months are whole rupiah and the last one takes the difference (PRO-191)', () => {
    // machine of 540,000,000 with 340,000,000 already depreciated and 34 months left
    const machine = remainingMonthlySchedule('straight_line', 200000000, 0, 34, 8);
    expect(machine.slice(0, 33).every((amount) => amount === 5882352)).toBe(true);
    expect(machine[33]).toBe(5882384);

    [
      monthlySchedule('straight_line', 13000000, 0, 5),
      monthlySchedule('double_declining', 12500000, 1000000, 5),
      remainingMonthlySchedule('double_declining', 200000000, 1000000, 34, 8),
    ].forEach((schedule) => expect(schedule.every(Number.isInteger)).toBe(true));
    expect(remainingMonthlySchedule('double_declining', 200000000, 1000000, 34, 8).reduce((a, b) => a + b, 0)).toBe(
      199000000
    );
  });

  test('double declining ends at the residual value', () => {
    const rows = calendarSchedule('double_declining', 100000000, 10000000, 4, '2026-01-31');

    expect(rows[0].expense + rows[1].expense).toBeGreaterThan(0);
    expect(rows[rows.length - 1].ending).toBe(10000000);
  });

  test('rows are calendar years and start in the month of the start date', () => {
    // starts 10 Mar 2021, 4 years: Mar 2021 .. Feb 2025
    const rows = calendarSchedule('straight_line', 48000, 0, 4, '2021-03-10');

    expect(rows.map((row) => row.year)).toEqual([2021, 2022, 2023, 2024, 2025]);
    expect(rows.map((row) => row.months)).toEqual([10, 12, 12, 12, 2]);
    expect(rows[0].expense).toBe(10000);
    expect(rows[4].ending).toBe(0);
  });

  test('a start on 1 January depreciates January and ends in December', () => {
    // QA-AT/001: 12,000,000 over 5 years from 1 Jan 2026 is 12 months in 2026 and ends Dec 2030
    const rows = calendarSchedule('straight_line', 12000000, 0, 5, '2026-01-01');

    expect(rows.map((row) => [row.year, row.months])).toEqual([
      [2026, 12],
      [2027, 12],
      [2028, 12],
      [2029, 12],
      [2030, 12],
    ]);
    expect(rows[0].expense).toBe(2400000);
  });

  test('a start in December is one month in that year', () => {
    const rows = calendarSchedule('straight_line', 1200, 0, 1, '2025-12-15');

    expect(rows.map((row) => [row.year, row.months])).toEqual([
      [2025, 1],
      [2026, 11],
    ]);
  });

  test('no schedule for non-depreciable assets', () => {
    expect(monthlySchedule('none', 1000, 1000, 5)).toEqual([]);
    expect(monthlySchedule('straight_line', 1000, 0, 0)).toEqual([]);
  });

  test('residual above cost depreciates nothing', () => {
    expect(monthlySchedule('straight_line', 1000, 2000, 2).every((amount) => amount === 0)).toBe(true);
  });
});

describe('disposalFigures', () => {
  const asset = {
    acquisitionCost: 12000000,
    residualValue: 0,
    depreciationMethod: 'straight_line',
    usefulLifeYears: 5,
    accumulatedDepreciation: 0,
    depreciationStartDate: '2026-01-01',
  };

  test('disposed on 16 Nov 2026 books January to October: 10 months', () => {
    const figures = disposalFigures(asset, '2026-11-16', 9000000);

    expect(figures.months).toBe(10);
    expect(figures.catchUp).toBe(2000000);
    expect(figures.accumulated).toBe(2000000);
    expect(figures.bookValue).toBe(10000000);
    expect(figures.gainLoss).toBe(-1000000);
    expect(figures.lastMonth).toEqual({ year: 2026, month: 9 });
  });

  test('disposed in the start month books nothing', () => {
    const figures = disposalFigures(asset, '2026-01-20', 12000000);

    expect(figures.months).toBe(0);
    expect(figures.catchUp).toBe(0);
    expect(figures.gainLoss).toBe(0);
  });

  test('depreciation already booked is not booked again, and never goes past cost minus residual', () => {
    expect(disposalFigures({ ...asset, accumulatedDepreciation: 1800000 }, '2026-11-16', 0).catchUp).toBe(200000);
    expect(disposalFigures(asset, '2040-01-01', 0).accumulated).toBe(12000000);
  });

  test('an asset that is not depreciated leaves at cost', () => {
    const figures = disposalFigures({ ...asset, depreciationMethod: 'none' }, '2026-11-16', 5000000);

    expect(figures.accumulated).toBe(0);
    expect(figures.gainLoss).toBe(-7000000);
  });
});
